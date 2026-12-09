//! One isolated evaluation, without network or credentials. Input is stdin:
//! a pyxis page can exceed an argv entry. Build as a scratch korrid example.
use korrid::script::{self, source::SourceSnapshot};
use std::{fs, io::Read, path::Path};

fn main() {
    let args: Vec<_> = std::env::args().skip(1).collect();
    let [folder, op] = args.as_slice() else { panic!("expected folder and operation") };
    let sources: Vec<_> = fs::read_dir(folder).unwrap().map(|e| e.unwrap().file_name().into_string().unwrap())
        .filter(|n| n.ends_with(".ts")).collect();
    let snapshot = SourceSnapshot::package_plugin(Path::new(folder), "plugin.ts", &sources).unwrap();
    let answer = if op == "declaration" {
        script::eval_plugin_snapshot(&snapshot).unwrap()
    } else {
        let mut input = String::new();
        std::io::stdin().take(4 * 1024 * 1024 + 1).read_to_string(&mut input).unwrap();
        script::call_plugin_operation_bounded(&snapshot, op, &input, 4 * 1024 * 1024).expect("handler")
    };
    println!("{answer}");
}
