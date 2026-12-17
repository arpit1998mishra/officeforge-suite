// OfficeForge Suite - by Arpit Mishra (https://arpitmishra.online)
// Hide the console window on Windows release builds.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    officeforge_lib::run()
}
