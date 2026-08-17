use std::fs;
use std::path::PathBuf;

use anyhow::{Context, Result};
use sha2::{Digest, Sha256};
use wasm_bindgen_cli_support::Bindgen;

fn main() -> Result<()> {
    let solver_root = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../..")
        .canonicalize()
        .context("resolve resolver workspace")?;
    let wasm_path =
        solver_root.join("target/wasm32-unknown-unknown/release/workshop_resolver.wasm");
    let output_path = solver_root.join("../generated/resolver");

    if output_path.exists() {
        fs::remove_dir_all(&output_path).context("remove prior generated resolver")?;
    }
    fs::create_dir_all(&output_path).context("create generated resolver directory")?;

    let mut bindgen = Bindgen::new();
    bindgen
        .input_path(&wasm_path)
        .out_name("workshop_resolver")
        .typescript(true)
        .omit_default_module_path(false)
        .remove_name_section(true)
        .remove_producers_section(true);
    bindgen
        .web(true)?
        .generate(&output_path)
        .with_context(|| format!("generate browser bindings from {}", wasm_path.display()))?;
    fs::write(
        output_path.join("workshop_resolver_url.ts"),
        "import resolverWasmUrl from './workshop_resolver_bg.wasm?url';\n\nexport default resolverWasmUrl;\n",
    )
    .context("write Vite resolver URL entry")?;

    let generated_wasm = output_path.join("workshop_resolver_bg.wasm");
    let wasm_bytes = fs::read(&generated_wasm).context("read generated resolver artifact")?;
    let integrity = serde_json::json!({
        "schemaVersion": 1,
        "artifact": "workshop_resolver_bg.wasm",
        "byteLength": wasm_bytes.len(),
        "sha256": format!("{:x}", Sha256::digest(&wasm_bytes)),
        "rustToolchain": "1.92.0",
        "pubgrub": "0.4.0",
        "wasmBindgen": "0.2.126",
    });
    fs::write(
        output_path.join("integrity.json"),
        format!("{}\n", serde_json::to_string_pretty(&integrity)?),
    )
    .context("write resolver integrity manifest")?;

    Ok(())
}
