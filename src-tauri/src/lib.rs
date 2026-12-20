// 앱 창을 띄우기만 함. 화면과 기능은 모두 웹 빌드(dist-web) 안에 있음.
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .run(tauri::generate_context!())
        .expect("error while running Practice and peace");
}
