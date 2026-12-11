use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

use anyhow::{Context, Result, ensure};
use sha2::{Digest, Sha256};
use wasm_bindgen_cli_support::Bindgen;

/// Set on this executable's own rustc-wrapper invocations; see `wrap_rustc`.
const RUSTC_WRAPPER_MARKER: &str = "WORKSHOP_RESOLVER_RUSTC_WRAPPER";

fn main() -> Result<()> {
    if std::env::var_os(RUSTC_WRAPPER_MARKER).is_some() {
        return wrap_rustc();
    }
    // `cargo run` provides the manifest directory at run time; the compiled-in
    // value can name an earlier checkout when the target directory is shared.
    let manifest_dir = std::env::var_os("CARGO_MANIFEST_DIR")
        .map_or_else(|| PathBuf::from(env!("CARGO_MANIFEST_DIR")), PathBuf::from);
    let solver_root = manifest_dir
        .join("../..")
        .canonicalize()
        .context("resolve resolver workspace")?;
    let wasm_path = build_wasm(&solver_root)?;
    let output_path = solver_root.join("../generated/resolver");

    if output_path.exists() {
        fs::remove_dir_all(&output_path).context("remove prior generated resolver")?;
    }
    fs::create_dir_all(&output_path).context("create generated resolver directory")?;

    let profile: serde_json::Value =
        serde_json::from_str(&workshop_resolver::solver_profile_json())?;
    let profile_path = solver_root.join("../generated/resolver-profile");
    fs::create_dir_all(&profile_path).context("create resolver resource profile directory")?;
    fs::write(
        profile_path.join("index.ts"),
        format!(
            "// Generated from the Rust resolver resource profile.\nexport const localPreviewSolverProfile = {} as const;\n",
            serde_json::to_string_pretty(&profile)?,
        ),
    )
    .context("write resolver resource profile")?;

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

/// Normalize source locations before compilation, including panic messages that
/// survive release stripping. Metadata resolves registry mirrors, custom Cargo
/// homes and source replacements without guessing their filesystem layout.
fn build_wasm(solver_root: &Path) -> Result<PathBuf> {
    let cargo = std::env::var_os("CARGO").unwrap_or_else(|| "cargo".into());
    let metadata = Command::new(&cargo)
        .current_dir(solver_root)
        .args(["metadata", "--locked", "--format-version", "1"])
        .output()
        .context("resolve resolver dependency source paths")?;
    ensure!(
        metadata.status.success(),
        "cargo metadata failed: {}",
        String::from_utf8_lossy(&metadata.stderr)
    );
    let metadata: serde_json::Value = serde_json::from_slice(&metadata.stdout)?;
    let mut flags = vec![
        // `wrap_rustc` replaces every `-C metadata`. Cargo cannot see that, so this
        // flag names the scheme: changing it rebuilds dependencies compiled
        // under an earlier one.
        "-Cmetadata=workshop-resolver-normalized-v1".to_owned(),
        format!("--remap-path-prefix={}=/resolver", solver_root.display()),
        "--remap-path-prefix=crates/=/resolver/crates/".to_owned(),
    ];
    for package in metadata["packages"].as_array().context("Cargo packages")? {
        if package["source"].is_null() {
            continue;
        }
        let manifest = Path::new(
            package["manifest_path"]
                .as_str()
                .context("Cargo manifest path")?,
        );
        let source = manifest
            .parent()
            .context("Cargo package source directory")?;
        let name = package["name"].as_str().context("Cargo package name")?;
        let version = package["version"]
            .as_str()
            .context("Cargo package version")?;
        flags.push(format!(
            "--remap-path-prefix={}=/cargo/{name}-{version}",
            source.display()
        ));
    }
    let target = solver_root.join("target");
    let status = Command::new(cargo)
        .current_dir(solver_root)
        .args([
            "build",
            "--locked",
            "--release",
            "--target",
            "wasm32-unknown-unknown",
            "-p",
            "workshop-resolver",
            "--target-dir",
        ])
        .arg(&target)
        // The committed artifact has one flag set, independent of a developer's
        // RUSTFLAGS or Cargo config. --target keeps these off host build tools.
        .env("CARGO_ENCODED_RUSTFLAGS", flags.join("\x1f"))
        .env(
            "RUSTC_WRAPPER",
            std::env::current_exe().context("locate resolver bindgen")?,
        )
        .env(RUSTC_WRAPPER_MARKER, "1")
        .status()
        .context("build resolver WASM")?;
    ensure!(status.success(), "resolver WASM build failed: {status}");
    Ok(target.join("wasm32-unknown-unknown/release/workshop_resolver.wasm"))
}

/// Runs as Cargo's `RUSTC_WRAPPER` for the WASM build. Cargo derives each
/// crate's `-C metadata` from, among other things, the `rustc -vV` of the host
/// that compiles its proc macros and build scripts, so the same sources built
/// on macOS and Linux get different symbol hashes, which reorder code and change
/// the optimized WASM. For target units this replaces that value with one
/// derived only from the crate's name, version, crate types and features.
/// Host units (no `--target`) and Cargo's own queries pass through unchanged.
fn wrap_rustc() -> Result<()> {
    let mut args = std::env::args_os().skip(1);
    let rustc = args.next().context("rustc path from Cargo")?;
    let mut args: Vec<std::ffi::OsString> = args.collect();
    if args.iter().any(|arg| arg == "--target") {
        let text: Vec<String> = args
            .iter()
            .map(|arg| arg.to_string_lossy().into_owned())
            .collect();
        let value_of = |flag: &str| {
            text.iter()
                .position(|arg| arg == flag)
                .and_then(|index| text.get(index + 1))
        };
        let mut identity = vec![
            value_of("--crate-name").cloned().unwrap_or_default(),
            std::env::var("CARGO_PKG_VERSION").unwrap_or_default(),
        ];
        for (index, arg) in text.iter().enumerate() {
            if matches!(arg.as_str(), "--crate-type" | "--cfg") {
                identity.push(text.get(index + 1).cloned().unwrap_or_default());
            }
        }
        let digest = format!("{:x}", Sha256::digest(identity.join("\n").as_bytes()));
        let metadata = format!("metadata={}", &digest[..16]);
        for index in 0..args.len() {
            let arg = args[index].to_string_lossy();
            if arg.starts_with("metadata=") && index > 0 && args[index - 1] == "-C" {
                args[index] = metadata.clone().into();
            } else if arg.starts_with("-Cmetadata=") {
                args[index] = format!("-C{metadata}").into();
            }
        }
    }
    let status = Command::new(rustc)
        .args(&args)
        .status()
        .context("run rustc")?;
    std::process::exit(status.code().unwrap_or(1));
}
