// 윈도우에서 실행할 때 검은 명령창이 같이 뜨지 않게 함
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    practice_and_peace_lib::run();
}
