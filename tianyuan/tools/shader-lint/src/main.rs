use std::{env, fs, process::ExitCode};

fn main() -> ExitCode {
    let mut valid = true;
    for path in env::args().skip(1) {
        match fs::read_to_string(&path) {
            Ok(source) => match naga::front::wgsl::parse_str(&source) {
                Ok(module) => {
                    let mut validator = naga::valid::Validator::new(naga::valid::ValidationFlags::all(), naga::valid::Capabilities::all());
                    match validator.validate(&module) {
                        Ok(_) => println!("naga: {path}: valid, zero warnings"),
                        Err(error) => { eprintln!("naga: {path}: {error:?}"); valid = false; }
                    }
                }
                Err(error) => { eprintln!("naga: {path}: {}", error.emit_to_string(&source)); valid = false; }
            },
            Err(error) => { eprintln!("naga: {path}: {error}"); valid = false; }
        }
    }
    if valid { ExitCode::SUCCESS } else { ExitCode::FAILURE }
}
