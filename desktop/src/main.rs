#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod bootstrap;
mod commands;
mod container;
mod features;
mod infra;
mod mcp;
mod models;
mod protocols;
mod shared;

#[cfg(test)]
#[path = "../test/support/mod.rs"]
mod testing;

fn main() {
    shared::env::export_directories();
    bootstrap::run();
}
