use std::process::Command;

fn main() {
    println!("cargo:rerun-if-changed=automation/src");
    println!("cargo:rerun-if-changed=automation/build.mjs");
    let status = Command::new("node")
        .arg("automation/build.mjs")
        .current_dir(env!("CARGO_MANIFEST_DIR"))
        .status()
        .expect(
            "failed to run `node automation/build.mjs`; install Node.js and run `pnpm install`",
        );
    if !status.success() {
        panic!(
            "`node automation/build.mjs` failed ({status}); run `pnpm install` at the repo root"
        );
    }
    tauri_build::build()
}
