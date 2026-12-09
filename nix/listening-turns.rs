//! Runs one listening handler of a plugin folder through korrid's own
//! evaluator (`korrid::script`), turn by turn: korrid's call, the requests it
//! returns performed with curl, the responses handed back, at most four calls
//! (ADR 0016's bound). Not part of korrid: copy it to
//! `services/korrid/examples/` in a scratch copy of Korri and
//! `cargo run --example listening_turns -- <folder> <operation> '<input json>'`.
//! With operation `declaration` it prints the evaluated exports instead.
use korrid::script::{self, source::SourceSnapshot};
use serde_json::{json, Value};
use std::path::Path;
use std::process::Command;

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let [folder, operation, rest @ ..] = args.as_slice() else {
        eprintln!("usage: listening_turns <folder> <operation|declaration> ['<input json>']");
        std::process::exit(2);
    };
    let mut sources: Vec<String> = std::fs::read_dir(folder)
        .expect("plugin folder")
        .filter_map(|e| e.ok()?.file_name().into_string().ok())
        .filter(|n| n.ends_with(".ts") || n.ends_with(".json"))
        .collect();
    sources.sort();
    let snapshot = SourceSnapshot::package_plugin(Path::new(folder), "plugin.ts", &sources)
        .unwrap_or_else(|e| fail(&format!("snapshot: {e}")));
    if operation == "declaration" {
        let declaration = script::eval_plugin_snapshot(&snapshot)
            .unwrap_or_else(|e| fail(&format!("evaluation: {e}")));
        println!("{declaration}");
        return;
    }
    let input: Value = serde_json::from_str(rest.first().map_or("{}", String::as_str))
        .unwrap_or_else(|e| fail(&format!("input: {e}")));
    let mut responses: Vec<Value> = Vec::new();
    for call in 1..=4 {
        let mut turn = input.clone();
        turn["responses"] = Value::Array(responses.clone());
        let output = script::call_plugin_operation_bounded(
            &snapshot,
            operation,
            &turn.to_string(),
            4 * 1024 * 1024,
        )
        .unwrap_or_else(|e| fail(&format!("call {call}: {e:?}")));
        let value: Value = serde_json::from_str(&output).expect("handler output is JSON");
        if value.get("_tag") == Some(&json!("HttpRequests")) {
            for request in value["requests"].as_array().expect("requests") {
                eprintln!("call {call}: {}", request);
                responses.push(perform(request));
            }
            continue;
        }
        println!("{}", serde_json::to_string_pretty(&json!({"calls": call, "result": value})).unwrap());
        return;
    }
    fail("the fourth call did not return a result");
}

fn perform(request: &Value) -> Value {
    let url = request["url"].as_str().expect("url");
    let mut curl = Command::new("curl");
    curl.args(["-sS", "-m", "30", "-o", "/dev/stdout", "-w", "\n%{http_code} %{url_effective}"]);
    if request["method"] == json!("POST") {
        curl.args(["-X", "POST", "--data-binary", request["body"].as_str().unwrap_or("")]);
    }
    for (name, value) in request["headers"].as_object().into_iter().flatten() {
        curl.args(["-H", &format!("{name}: {}", value.as_str().unwrap_or(""))]);
    }
    let out = curl.arg(url).output().expect("curl");
    let text = String::from_utf8_lossy(&out.stdout).into_owned();
    let (body, tail) = text.rsplit_once('\n').unwrap_or(("", &text));
    let (status, final_url) = tail.split_once(' ').unwrap_or(("0", url));
    let status: u16 = status.parse().unwrap_or(0);
    eprintln!("  -> {status} {} bytes", body.len());
    json!({
        "status": status,
        "ok": (200..300).contains(&status),
        "url": final_url,
        "headers": {},
        "text": body,
    })
}

fn fail(message: &str) -> ! {
    eprintln!("listening_turns: {message}");
    std::process::exit(1);
}
