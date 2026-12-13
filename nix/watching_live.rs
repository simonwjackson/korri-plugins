//! `watching_eval <folder> live <address> <token file> [--write] [--write-played]`:
//! every watching handler against a real server, turn by turn, through
//! korrid's evaluator and admission (watching-eval.rs). curl performs each
//! request. The token is read from its file and put in place of
//! `{credential:access-token}` only when a request is sent, only over HTTPS
//! to the address's own host, on curl's standard input (never an argument),
//! and no redirect is followed. Nothing prints the token; a response that
//! repeats it fails, as in korrid (`CredentialRepeated`).
//!
//! Without `--write` nothing is written to the account. `--write` marks one
//! watched and one unwatched item with the mark each already has, and
//! reports the first Continue watching item at its own position.
//! `--write-played` also reports a watched movie as played to its end.
use serde_json::{json, Value};
use std::io::Write;
use std::process::{Command, Stdio};

const PLACEHOLDER: &str = "{credential:access-token}";

struct Live<'a> {
    snapshot: &'a korrid::script::source::SourceSnapshot,
    settings: Value,
    host: String,
    token: String,
}

pub fn run(snapshot: &korrid::script::source::SourceSnapshot, address: &str, token_file: &str, flags: &[String]) -> bool {
    let token = std::fs::read_to_string(token_file)
        .unwrap_or_else(|_| crate::fail("cannot read the token file"))
        .trim()
        .to_owned();
    if token.is_empty() {
        crate::fail("the token file is empty");
    }
    let host = url::Url::parse(address)
        .ok()
        .and_then(|u| u.host_str().map(str::to_owned))
        .unwrap_or_else(|| crate::fail("the address is not a URL"));
    let live = Live { snapshot, settings: json!({ "plugin": { "address": address } }), host, token };
    let write = flags.iter().any(|f| f == "--write");
    let write_played = flags.iter().any(|f| f == "--write-played");
    match live.all(write, write_played) {
        Ok(()) => {
            println!("PASS live");
            true
        }
        Err(e) => {
            println!("FAIL live: {}", live.redact(&e));
            false
        }
    }
}

impl Live<'_> {
    fn all(&self, write: bool, write_played: bool) -> Result<(), String> {
        let movies = self.pages("movies.list", "movies")?;
        let shows = self.pages("shows.list", "shows")?;
        if let Some(show) = shows.first() {
            let id = &show["id"];
            let seasons = self.drive("seasons.list", json!({ "showId": id }))?;
            let episodes = self.drive("episodes.list", json!({ "showId": id }))?;
            println!("  first show: {} seasons, {} episodes", len(&seasons), len(&episodes));
        }
        let resume = self.drive("resume.list", json!({}))?;
        println!("  continue watching: {} rows", len(&resume));
        for (what, item) in [("movie", movies.first()), ("show", shows.first())] {
            if let Some(title) = item.and_then(|i| i["title"].as_str()) {
                let found = self.drive("search", json!({ "text": title.to_uppercase() }))?;
                println!("  search for the first {what}'s title in capitals: {} movies, {} shows", len(&found["movies"]), len(&found["shows"]));
            }
        }
        if let Some(item) = movies.first() {
            let release = &item["releases"][0]["id"];
            let stream = self.drive("release.resolve-stream", json!({ "releaseId": release }))?;
            self.probe(&stream)?;
            if let Some(cover) = item["coverUrl"].as_str() {
                let (status, kind, bytes) = self.curl(cover, None, &[])?;
                println!("  cover without a credential: HTTP {status}, {kind}, {bytes} bytes");
            }
        }
        if write {
            self.writes(&movies, &resume)?;
        }
        if write_played {
            let played = movies.iter().find(|m| m["position"]["played"] == json!(true));
            if let Some(movie) = played {
                let seconds = movie["durationSeconds"].as_f64().unwrap_or(0.0);
                self.drive("playback.report", json!({ "movieId": movie["id"], "seconds": seconds, "played": true, "deviceName": "live-check" }))?;
                println!("  reported a watched movie as played to its end");
            }
        }
        Ok(())
    }

    fn writes(&self, movies: &[Value], resume: &Value) -> Result<(), String> {
        for played in [true, false] {
            if let Some(movie) = movies.iter().find(|m| m["position"]["played"] == json!(played)) {
                self.drive("played.set", json!({ "itemId": movie["id"], "played": played }))?;
                println!("  played.set {played} on a movie that is already {played}");
            }
        }
        let Some(row) = resume.as_array().and_then(|rows| rows.first()) else {
            println!("  no Continue watching row to report");
            return Ok(());
        };
        let (key, item) = if row["kind"] == "movie" { ("movieId", &row["movie"]) } else { ("episodeId", &row["episode"]) };
        let seconds = item["position"]["seconds"].as_f64().unwrap_or(0.0);
        self.drive("playback.report", json!({ key: item["id"], "seconds": seconds, "played": false, "deviceName": "live-check" }))?;
        let again = self.drive("resume.list", json!({}))?;
        let now = again.as_array().into_iter().flatten().find_map(|r| {
            let i = if r["kind"] == "movie" { &r["movie"] } else { &r["episode"] };
            (i["id"] == item["id"]).then(|| i["position"]["seconds"].as_f64().unwrap_or(-1.0))
        });
        println!("  reported {seconds:.1} s; the server now has {now:?} s");
        Ok(())
    }

    fn pages(&self, operation: &str, key: &str) -> Result<Vec<Value>, String> {
        let (mut all, mut cursor, mut pages) = (Vec::new(), None::<Value>, 0);
        loop {
            let fields = cursor.as_ref().map_or_else(|| json!({}), |c| json!({ "cursor": c }));
            let page = self.drive(operation, fields)?;
            pages += 1;
            all.extend(page[key].as_array().into_iter().flatten().cloned());
            match page.get("cursor") {
                Some(next) if pages < 200 => cursor = Some(next.clone()),
                Some(_) => return Err(format!("{operation}: more than 200 pages")),
                None => break,
            }
        }
        println!("  {operation}: {} {key} in {pages} pages", all.len());
        Ok(all)
    }

    /// One handler to its result: at most four calls (ADR 0016).
    fn drive(&self, operation: &str, fields: Value) -> Result<Value, String> {
        let mut input = json!({ "sourceId": "@dev:jellyfin", "settings": self.settings });
        for (k, v) in fields.as_object().into_iter().flatten() {
            input[k] = v.clone();
        }
        let mut responses = Vec::new();
        for call in 1..=4 {
            input["responses"] = Value::Array(responses.clone());
            let output = crate::call(self.snapshot, operation, &input).map_err(|e| format!("{operation}: {e}"))?;
            let Some(requests) = crate::requests(&output).map_err(|e| format!("{operation}: {e}"))? else {
                crate::admit(operation, &input, &output).map_err(|e| format!("{operation} not admitted: {e}"))?;
                println!("ok {operation}: {call} calls");
                return Ok(output);
            };
            for request in requests.as_array().into_iter().flatten() {
                responses.push(self.perform(request).map_err(|e| format!("{operation}: {e}"))?);
            }
        }
        Err(format!("{operation}: the fourth call did not return a result"))
    }

    /// One request as korrid sends it: the query set on the URL, the
    /// credential put in, a JSON or empty form body for a POST.
    fn perform(&self, request: &Value) -> Result<Value, String> {
        let mut url = url::Url::parse(request["url"].as_str().unwrap_or_default()).map_err(|e| e.to_string())?;
        if let Some(query) = request["query"].as_object() {
            let mut pairs: Vec<(String, String)> = url.query_pairs().into_owned().filter(|(k, _)| !query.contains_key(k)).collect();
            pairs.extend(query.iter().map(|(k, v)| (k.clone(), v.as_str().map_or_else(|| v.to_string(), str::to_owned))));
            url.query_pairs_mut().clear().extend_pairs(pairs);
        }
        let mut headers: Vec<(String, String)> = request["headers"]
            .as_object()
            .into_iter()
            .flatten()
            .map(|(k, v)| (k.clone(), v.as_str().unwrap_or_default().to_owned()))
            .collect();
        let body = (request["method"] == "POST").then(|| {
            if request.get("body").is_none() {
                headers.push(("content-type".into(), "application/x-www-form-urlencoded".into()));
            }
            request["body"].as_str().unwrap_or_default().to_owned()
        });
        let (status, _, text) = self.curl_text(url.as_str(), body.as_deref(), &headers)?;
        if text.contains(&self.token) {
            return Err("a response repeats the credential".into());
        }
        if status == 401 {
            return Err("credentialUnauthorized (HTTP 401)".into());
        }
        Ok(json!({ "status": status, "ok": (200..300).contains(&status), "url": url.as_str(), "headers": {}, "text": text }))
    }

    /// A few bytes of the stream, with its headers, as the player asks.
    fn probe(&self, stream: &Value) -> Result<(), String> {
        let mut headers: Vec<(String, String)> = stream["headers"]
            .as_object()
            .into_iter()
            .flatten()
            .map(|(k, v)| (k.clone(), v.as_str().unwrap_or_default().to_owned()))
            .collect();
        headers.push(("range".into(), "bytes=0-1023".into()));
        let (status, kind, bytes) = self.curl(stream["url"].as_str().unwrap_or_default(), None, &headers)?;
        println!("  stream: HTTP {status}, {kind}, {bytes} bytes of the first 1024");
        if !(200..300).contains(&status) {
            return Err(format!("the stream answered HTTP {status}"));
        }
        Ok(())
    }

    fn curl_text(&self, url: &str, body: Option<&str>, headers: &[(String, String)]) -> Result<(u16, String, String), String> {
        let out = self.curl_raw(url, body, headers)?;
        Ok((out.0, out.1, String::from_utf8_lossy(&out.2).into_owned()))
    }

    fn curl(&self, url: &str, body: Option<&str>, headers: &[(String, String)]) -> Result<(u16, String, usize), String> {
        let out = self.curl_raw(url, body, headers)?;
        Ok((out.0, out.1, out.2.len()))
    }

    fn curl_raw(&self, url: &str, body: Option<&str>, headers: &[(String, String)]) -> Result<(u16, String, Vec<u8>), String> {
        let parsed = url::Url::parse(url).map_err(|e| e.to_string())?;
        let mut lines = String::new();
        for (name, value) in headers {
            let value = if value.contains(PLACEHOLDER) {
                if parsed.scheme() != "https" || parsed.host_str() != Some(self.host.as_str()) {
                    return Err("refused: a credential to another host or without HTTPS".into());
                }
                value.replace(PLACEHOLDER, &self.token)
            } else {
                value.clone()
            };
            lines.push_str(&format!("{name}: {value}\n"));
        }
        let marker = "\n--korri-live-status--";
        let mut curl = Command::new("curl");
        curl.args(["-sS", "-m", "60", "--max-filesize", "8388608", "-H", "@-", "-w", &format!("{marker}%{{http_code}} %{{content_type}}")]);
        if let Some(body) = body {
            curl.args(["-X", "POST", "--data-binary", body]);
        }
        let mut child = curl.arg(url).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped()).spawn().map_err(|e| e.to_string())?;
        child.stdin.take().unwrap().write_all(lines.as_bytes()).map_err(|e| e.to_string())?;
        let out = child.wait_with_output().map_err(|e| e.to_string())?;
        let stdout = out.stdout;
        let at = find(&stdout, marker.as_bytes()).ok_or_else(|| format!("curl failed: {}", self.redact(&String::from_utf8_lossy(&out.stderr))))?;
        let tail = String::from_utf8_lossy(&stdout[at + marker.len()..]).into_owned();
        let (status, kind) = tail.split_once(' ').unwrap_or((&tail, ""));
        // No HTTP answer (DNS, connect, TLS, timeout): korrid's
        // ProviderUnreachable, never given to the handler.
        let status: u16 = status.parse().unwrap_or(0);
        if status == 0 {
            return Err(format!("unreachable: {}", self.redact(String::from_utf8_lossy(&out.stderr).trim())));
        }
        Ok((status, kind.to_owned(), stdout[..at].to_vec()))
    }

    fn redact(&self, text: &str) -> String {
        text.replace(&self.token, "<token>")
    }
}

fn find(haystack: &[u8], needle: &[u8]) -> Option<usize> {
    haystack.windows(needle.len()).rposition(|w| w == needle)
}

fn len(value: &Value) -> usize {
    value.as_array().map_or(0, Vec::len)
}
