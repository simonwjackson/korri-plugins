//! Runs a watching plugin folder through korrid's own evaluator
//! (`korrid::script`) and korrid's own admission types
//! (`korrid::watching::source`, `deny_unknown_fields`). Not part of korrid:
//! nix/watching-eval.sh copies it to `services/korrid/examples/` in a scratch
//! copy of Korri.
//!
//!   watching_eval <folder> declaration
//!   watching_eval <folder> cases <cases.json>
//!   watching_eval <folder> live <address> <token file> [--write]
//!
//! `cases` replays nix/jellyfin-cases.ts turn by turn with no network.
//! `live` drives every handler against a real server (watching_live.rs).
use korrid::acquisition::turns::PluginHttpRequests;
use korrid::script::{self, source::SourceSnapshot};
use korrid::watching::source as w;
use serde_json::{json, Value};
use std::path::Path;

#[path = "watching_live.rs"]
mod live;

const MAX_INPUT: usize = 4 * 1024 * 1024;

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let (folder, mode, rest) = match args.as_slice() {
        [folder, mode, rest @ ..] => (folder.as_str(), mode.as_str(), rest),
        _ => fail("usage: watching_eval <folder> declaration | cases <json> | live <address> <token file> [--write]"),
    };
    let snapshot = snapshot(folder);
    let ok = match (mode, rest) {
        ("declaration", []) => declaration(folder, &snapshot),
        ("cases", [file]) => cases(&snapshot, file),
        ("live", [address, token, flags @ ..]) => live::run(&snapshot, address, token, flags),
        _ => fail("unknown mode or arguments"),
    };
    std::process::exit(if ok { 0 } else { 1 });
}

fn snapshot(folder: &str) -> SourceSnapshot {
    SourceSnapshot::package_plugin(Path::new(folder), "plugin.ts", &snapshot_sources(folder))
        .unwrap_or_else(|e| fail(&format!("snapshot: {e}")))
}

/// One handler call, with listening's result budget (the one korrid's
/// watching turns use, `media::turns`).
pub fn call(snapshot: &SourceSnapshot, operation: &str, input: &Value) -> Result<Value, String> {
    let output = script::call_listening_operation(snapshot, operation, &input.to_string(), MAX_INPUT)
        .map_err(|e| e.to_string())?;
    serde_json::from_str(&output).map_err(|e| e.to_string())
}

/// The requests of a turn, read as korrid reads them, or none for a result.
pub fn requests(output: &Value) -> Result<Option<Value>, String> {
    if output.get("_tag") != Some(&json!("HttpRequests")) {
        return Ok(None);
    }
    let strict: PluginHttpRequests = serde_json::from_value(output.clone()).map_err(|e| e.to_string())?;
    if strict.requests.is_empty() || strict.requests.len() > 8 {
        return Err("a turn must ask for 1 to 8 requests".into());
    }
    Ok(Some(output["requests"].clone()))
}

/// A final result, decoded and admitted as korrid's watching source does.
pub fn admit(operation: &str, input: &Value, result: &Value) -> Result<(), String> {
    fn de<T: serde::de::DeserializeOwned>(v: &Value) -> Result<T, String> {
        serde_json::from_value(v.clone()).map_err(|e| e.to_string())
    }
    let show = input["showId"].as_str().unwrap_or_default();
    let admitted = match operation {
        "movies.list" => de::<w::Movies>(result)?.movies.iter().try_for_each(w::Movie::admit),
        "shows.list" => de::<w::Shows>(result)?.shows.iter().try_for_each(w::Show::admit),
        "seasons.list" => de::<Vec<w::Season>>(result)?.iter().try_for_each(|s| s.admit(show)),
        "episodes.list" => de::<Vec<w::Episode>>(result)?.iter().try_for_each(|e| e.admit(Some(show))),
        "resume.list" => de::<Vec<w::Item>>(result)?.iter().try_for_each(w::Item::admit),
        "search" => de::<w::Found>(result)?.admit(),
        "release.resolve-stream" => de::<korrid::media::release::Stream>(result)?.admit(),
        "played.set" | "playback.report" => return de::<()>(result),
        other => return Err(format!("unknown operation {other}")),
    };
    admitted.map_err(|e| format!("{e:?}"))
}

fn declaration(folder: &str, snapshot: &SourceSnapshot) -> bool {
    let sources: Vec<String> = snapshot_sources(folder);
    let id = match korrid::dev_plugins::check_declaration(Path::new(folder), &sources, "@dev") {
        Ok(id) => id,
        Err(e) => {
            println!("FAIL declaration: {e}");
            return false;
        }
    };
    let registry = korrid::plugin::PluginRegistry::from_installed(vec![
        korrid::plugin_installation::EnabledPackage {
            id: id.clone(),
            package: folder.into(),
            files: Default::default(),
            entry: "plugin.ts".into(),
            sources,
            requires: Vec::new(),
        },
    ])
    .unwrap_or_else(|e| fail(&format!("registry: {e}")));
    let watching: Vec<String> = registry.watching_sources().iter().map(|(s, _)| s.id.clone()).collect();
    let movies = korrid::media::turns::offers(snapshot, &["movies.list"]);
    let shows = korrid::media::turns::offers(snapshot, &["shows.list", "seasons.list", "episodes.list"]);
    let settings = korrid::launcher::typed_settings::describe(snapshot, &format!("{id}/default"), "eval")
        .unwrap_or_else(|e| fail(&format!("settings.describe: {e}")));
    let address = &settings.schema["properties"]["plugin"]["properties"]["address"];
    println!("declaration: {id}; watching {watching:?}; movies {movies}; shows {shows}; address {address}");
    let ok = watching == ["@dev:jellyfin"] && movies && shows && address["x-korri-scope"] == "device";
    println!("{} declaration", if ok { "PASS" } else { "FAIL" });
    ok
}

fn snapshot_sources(folder: &str) -> Vec<String> {
    let mut sources: Vec<String> = std::fs::read_dir(folder)
        .unwrap_or_else(|e| fail(&format!("folder: {e}")))
        .filter_map(|e| e.ok()?.file_name().into_string().ok())
        .filter(|n| n.ends_with(".ts"))
        .collect();
    sources.sort();
    sources
}

fn cases(snapshot: &SourceSnapshot, file: &str) -> bool {
    let text = std::fs::read_to_string(file).unwrap_or_else(|e| fail(&format!("cases: {e}")));
    let all: Value = serde_json::from_str(&text).unwrap_or_else(|e| fail(&format!("cases: {e}")));
    let (mut passed, mut failed) = (0, 0);
    for case in all["cases"].as_array().into_iter().flatten() {
        let outcome = replay(snapshot, case);
        report(&case["name"], outcome, &mut passed, &mut failed);
    }
    for case in all["failures"].as_array().into_iter().flatten() {
        let mut input = case["input"].clone();
        input["responses"] = case["responses"].clone();
        let want = case["message"].as_str().unwrap_or_default();
        let outcome = match call(snapshot, case["operation"].as_str().unwrap_or_default(), &input) {
            Err(e) if e.contains(want) => Ok(()),
            Err(e) => Err(format!("threw {e}, wanted {want}")),
            Ok(v) => Err(format!("returned {v}")),
        };
        report(&json!(format!("throws: {}", case["name"].as_str().unwrap_or_default())), outcome, &mut passed, &mut failed);
    }
    println!("cases: {passed} passed, {failed} failed");
    failed == 0
}

fn report(name: &Value, outcome: Result<(), String>, passed: &mut u32, failed: &mut u32) {
    match outcome {
        Ok(()) => {
            *passed += 1;
            println!("PASS {}", name.as_str().unwrap_or_default());
        }
        Err(e) => {
            *failed += 1;
            println!("FAIL {}: {e}", name.as_str().unwrap_or_default());
        }
    }
}

fn replay(snapshot: &SourceSnapshot, case: &Value) -> Result<(), String> {
    let operation = case["operation"].as_str().unwrap_or_default();
    let mut input = case["input"].clone();
    let mut responses: Vec<Value> = Vec::new();
    for (i, turn) in case["turns"].as_array().into_iter().flatten().enumerate() {
        input["responses"] = Value::Array(responses.clone());
        let asked = requests(&call(snapshot, operation, &input)?)?;
        if asked.as_ref() != Some(&turn["requests"]) {
            return Err(format!("turn {}: asked {asked:?}", i + 1));
        }
        responses.extend(turn["responses"].as_array().into_iter().flatten().cloned());
    }
    input["responses"] = Value::Array(responses);
    let result = call(snapshot, operation, &input)?;
    if result != case["result"] {
        return Err(format!("result {result}"));
    }
    admit(operation, &input, &result)
}

pub fn fail(message: &str) -> ! {
    eprintln!("watching_eval: {message}");
    std::process::exit(2);
}
