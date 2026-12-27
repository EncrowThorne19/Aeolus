//! `N` in Subjects: where a new conversation works.
use super::projects::{grouped, list, next_seq};
use super::*;
use crate::daemon::Failure;

fn chooser(data: Value) -> App {
    let mut a = list(data);
    press(&mut a, Char('N'));
    assert_eq!(a.overlay, "New conversation");
    a
}

fn typed(a: &App) -> &str {
    a.places.as_ref().unwrap().input.text()
}

fn enter(a: &mut App, text: &str) {
    for c in text.chars() {
        press(a, Char(c));
    }
}

fn clear(a: &mut App) {
    while !typed(a).is_empty() {
        press(a, Backspace);
    }
}

fn names(a: &App) -> Vec<String> {
    a.place_choices().into_iter().map(|c| c.name).collect()
}

/// The next read of a directory. It has no body.
fn read(a: &mut App) -> Option<(u64, String)> {
    let (number, path, body) = a.take_listing()?;
    assert_eq!(body, None);
    Some((number, path))
}

fn answer(a: &mut App, number: u64, path: &str, folders: &[&str]) {
    a.receive_listing(number, Ok(json!({"path":path,"folders":folders})));
}

fn target(a: &App) -> Option<Value> {
    creating(a)
}

#[test]
fn a_new_conversation_starts_in_general_or_a_known_project() {
    let mut a = chooser(grouped());
    assert_eq!(names(&a), ["General", "parser", "site"]);
    let shown = rows(&a, 120);
    assert!(shown.contains("Search a project or type a path"), "{shown}");
    assert!(shown.contains("General") && shown.contains("/work/site"));
    press(&mut a, Enter);
    assert!(a.overlay.is_empty() && a.places.is_none());
    assert!(a.inserting() && a.current() == "main");
    assert_eq!(target(&a), Some(json!({"general":true})));
    assert!(rows(&a, 120).contains("New conversation in General"));
    // The draft stays a new conversation while its text comes and goes.
    a.paste("x");
    press(&mut a, Backspace);
    let (path, body) = {
        a.paste("Plan a trip");
        a.request_mode(None).unwrap()
    };
    assert_eq!(path, "projects/create");
    let mut keys: Vec<_> = body.as_object().unwrap().keys().cloned().collect();
    keys.sort();
    assert_eq!(keys, ["general", "requestId", "text"], "{body}");
    assert_eq!(body["general"], true);

    // Text searches names and paths. A selected row needs no path.
    let mut a = chooser(grouped());
    enter(&mut a, "WORK/S");
    assert_eq!(names(&a), ["site"]);
    press(&mut a, Enter);
    assert_eq!(target(&a), Some(json!({"cwd":"/work/site"})));
    // An empty draft for another new conversation can be sent elsewhere.
    ctrl(&mut a, 'k');
    tree_focus(&mut a);
    press(&mut a, Char('N'));
    for key in [Up, Down, Down, Down, Up] {
        press(&mut a, key);
    }
    press(&mut a, Enter);
    assert_eq!(target(&a), Some(json!({"cwd":"/work/parser"})));

    let mut a = chooser(grouped());
    enter(&mut a, "nothing");
    assert!(names(&a).is_empty());
    press(&mut a, Enter);
    let hint = "No project has this name. Type a path with / or ~.";
    assert!(rows(&a, 80).contains(hint));
    press(&mut a, Backspace);
    assert!(!rows(&a, 80).contains(hint));
    press(&mut a, Esc);
    assert!(a.overlay.is_empty() && a.places.is_none());
    assert_eq!((target(&a), a.focus), (None, Focus::Tree));
}

#[test]
fn a_typed_path_is_completed_with_the_folders_of_the_daemon() {
    let mut a = chooser(grouped());
    enter(&mut a, "/");
    let (root, path) = read(&mut a).unwrap();
    assert_eq!(path, "directories?path=/");
    assert!(names(&a).is_empty() && rows(&a, 80).contains("Loading…"));
    answer(&mut a, root, "/", &["data", "home", "work"]);
    assert_eq!(names(&a), ["data", "home", "work"]);
    enter(&mut a, "wo");
    assert_eq!(names(&a), ["work"]);
    assert_eq!(read(&mut a), None, "the same directory is listed once");
    press(&mut a, Tab);
    assert_eq!(typed(&a), "/work/");
    let (work, path) = read(&mut a).unwrap();
    assert_eq!(path, "directories?path=/work");
    answer(&mut a, work, "/work", &["parser", "parser old", "site"]);
    // Tab goes as far as all matches agree, then the arrows choose one.
    enter(&mut a, "p");
    press(&mut a, Tab);
    assert_eq!(typed(&a), "/work/parser");
    assert_eq!(names(&a), ["parser", "parser old"]);
    press(&mut a, Tab);
    assert_eq!(typed(&a), "/work/parser");
    press(&mut a, Down);
    press(&mut a, Down);
    press(&mut a, Tab);
    assert_eq!(typed(&a), "/work/parser old/");
    let (_, path) = read(&mut a).unwrap();
    assert_eq!(path, "directories?path=/work/parser%20old");
    // Tab continues a known project the same way.
    clear(&mut a);
    press(&mut a, Down);
    press(&mut a, Tab);
    assert_eq!(typed(&a), "/work/parser/");
    // The home directory and other characters.
    clear(&mut a);
    enter(&mut a, "~");
    let (home, path) = read(&mut a).unwrap();
    assert_eq!(path, "directories?path=~");
    answer(&mut a, home, "/home/user", &["Übung & Test"]);
    press(&mut a, Tab);
    assert_eq!(typed(&a), "~/Übung & Test/");
    let (_, path) = read(&mut a).unwrap();
    assert_eq!(path, "directories?path=~/%C3%9Cbung%20%26%20Test");
    // A chosen folder is the directory that the daemon listed, not its text.
    clear(&mut a);
    enter(&mut a, "~/");
    let (home, _) = read(&mut a).unwrap();
    answer(&mut a, home, "/home/user", &["notes"]);
    press(&mut a, Down);
    press(&mut a, Enter);
    assert_eq!(target(&a), Some(json!({"cwd":"/home/user/notes"})));
}

#[test]
fn late_answers_for_another_directory_change_nothing() {
    let mut a = chooser(grouped());
    enter(&mut a, "/");
    let (root, _) = read(&mut a).unwrap();
    enter(&mut a, "work/");
    let (work, _) = read(&mut a).unwrap();
    // Three directories are typed at once. Only the last one is read.
    a.paste("a/b/");
    let (deep, path) = read(&mut a).unwrap();
    assert_eq!(path, "directories?path=/work/a/b");
    assert_eq!(read(&mut a), None);
    answer(&mut a, work, "/work", &["parser"]);
    assert!(names(&a).is_empty() && rows(&a, 80).contains("Loading…"));
    answer(&mut a, deep, "/work/a/b", &["deep"]);
    answer(&mut a, root, "/", &["work"]);
    assert_eq!(names(&a), ["deep"]);

    // The same holds for the check of a path and for a closed dialog.
    enter(&mut a, "d");
    press(&mut a, Enter);
    let (check, path) = read(&mut a).unwrap();
    assert_eq!(path, "directories?path=/work/a/b/d");
    press(&mut a, Enter);
    assert_eq!(read(&mut a), None, "one check at a time");
    enter(&mut a, "e");
    answer(&mut a, check, "/work/a/b/d", &[]);
    assert_eq!(a.overlay, "New conversation");
    press(&mut a, Enter);
    let (check, _) = read(&mut a).unwrap();
    press(&mut a, Esc);
    answer(&mut a, check, "/work/a/b/de", &[]);
    assert_eq!((target(&a), a.focus), (None, Focus::Tree));
    press(&mut a, Char('N'));
    answer(&mut a, check, "/work/a/b/de", &[]);
    assert_eq!(a.overlay, "New conversation");
}

#[test]
fn a_typed_path_is_checked_before_the_draft_opens() {
    let mut a = chooser(grouped());
    a.paste("~/missing/\n");
    let (list, _) = read(&mut a).unwrap();
    let refused = |text: &str| Err(Failure::Rejected(format!("Error: {text}")));
    a.receive_listing(list, refused("This directory does not exist."));
    assert!(rows(&a, 80).contains("This directory does not exist."));
    // Enter asks again, because it can exist by now.
    press(&mut a, Enter);
    let (check, path) = read(&mut a).unwrap();
    assert_eq!(path, "directories?path=~/missing");
    a.receive_listing(check, refused("Still missing."));
    assert!(rows(&a, 80).contains("Still missing."));
    assert_eq!(typed(&a).trim_end(), "~/missing/");
    press(&mut a, Enter);
    let (check, _) = read(&mut a).unwrap();
    a.receive_listing(check, Err(Failure::Transport("No response".into())));
    assert!(rows(&a, 80).contains("Could not read the folders. · No response"));
    press(&mut a, Enter);
    let (check, _) = read(&mut a).unwrap();
    // The daemon names the directory. Its folders below do not matter.
    answer(&mut a, check, "/home/user/missing", &["src"]);
    assert_eq!(target(&a), Some(json!({"cwd":"/home/user/missing"})));
    assert!(a.inserting());
}

#[test]
fn new_here_follows_the_heading_and_general() {
    for (row, body) in [
        ("project:/work/site", json!({"cwd":"/work/site"})),
        ("docs", json!({"cwd":"/work/site/docs"})),
        ("project:general", json!({"general":true})),
        ("notes", json!({"general":true})),
    ] {
        let mut a = list(grouped());
        select_subject(&mut a, row);
        assert!(bottom(&a, 200).contains("n new here"), "{row}");
        press(&mut a, Char('n'));
        assert_eq!(target(&a), Some(body), "{row}");
    }
    let mut a = list(grouped());
    select_subject(&mut a, "archived");
    assert!(!bottom(&a, 200).contains("n new here"));
    press(&mut a, Char('n'));
    assert_eq!(target(&a), None);
}

#[test]
fn a_draft_with_text_keeps_its_recipient_and_opens_no_dialog() {
    let mut a = list(grouped());
    a.tabs[0].text.insert_str("keep");
    press(&mut a, Char('N'));
    assert!(a.overlay.is_empty() && a.places.is_none());
    assert!(a.info.starts_with("Console draft is not empty"));
    a.tabs[0].text = Default::default();
    press(&mut a, Char('N'));
    // Something else can fill the draft while the dialog is open.
    let question = ("inbox/q/answer".to_owned(), json!({"questionId":"q"}));
    a.tabs[0].recipient = Some(question.clone());
    press(&mut a, Enter);
    assert_eq!(a.tabs[0].recipient, Some(question));
    assert!(a.info.starts_with("Console draft is not empty"));
}

#[test]
fn an_older_daemon_offers_projects_and_a_path_without_completion() {
    let mut data = grouped();
    data["features"].as_object_mut().unwrap().remove("projects");
    let mut a = chooser(data.clone());
    assert_eq!(names(&a), ["parser", "site"]);
    enter(&mut a, "~/work/new/");
    assert_eq!(read(&mut a), None);
    assert!(!rows(&a, 80).contains("Loading"));
    press(&mut a, Tab);
    assert_eq!(typed(&a), "~/work/new/");
    press(&mut a, Enter);
    assert_eq!(target(&a), Some(json!({"cwd":"~/work/new"})));
    // It has no General to create in, whatever the row says.
    let mut a = list(data.clone());
    select_subject(&mut a, "notes");
    assert!(!bottom(&a, 200).contains("n new here"));
    press(&mut a, Char('n'));
    assert_eq!(target(&a), None);
    data.as_object_mut().unwrap().remove("profiles");
    let mut a = list(data);
    assert!(!bottom(&a, 200).contains("N new elsewhere"));
    press(&mut a, Char('N'));
    assert!(a.overlay.is_empty());
}

#[test]
fn a_long_list_keeps_the_selected_row_in_view() {
    let long = "重写解析器并补充所有边界情况的测试".repeat(3);
    let mut a = chooser(grouped());
    enter(&mut a, "/");
    let (number, _) = read(&mut a).unwrap();
    let mut folders: Vec<_> = (0..40).map(|i| format!("folder {i:02}")).collect();
    folders.push(long.clone());
    let answer = json!({"path":"/","folders":folders,"truncated":true});
    a.receive_listing(number, Ok(answer));
    for width in [40, 80, 140] {
        assert!(rows(&a, width).contains("Not all folders are listed."));
        assert!(!rows(&a, width).contains("folder 30"));
    }
    for _ in 0..31 {
        press(&mut a, Down);
    }
    assert!(rows(&a, 80).contains("folder 30") && !rows(&a, 80).contains("folder 00"));
    press(&mut a, Up);
    press(&mut a, Up);
    assert!(rows(&a, 80).contains("folder 28"));
    for _ in 0..40 {
        press(&mut a, Down);
    }
    for width in [40, 60, 140] {
        let (b, caret) = caret_frame(&a, width, 30);
        let (x, y) = caret.unwrap();
        // One cell of text before the caret, then a blank and the border.
        assert_eq!(b[(x - 3, y)].symbol(), "│");
        let end = x - 3 + width.min(72) - 1;
        for row in y..y + 10 {
            assert_eq!(b[(end, row)].symbol(), "│", "{width} {row}");
        }
    }
    // A snapshot that adds a project does not move the typed path.
    let mut next = next_seq(&a);
    next["subjects"][0]["title"] = json!("Changed");
    a.update_snapshot(next);
    assert_eq!(typed(&a), "/");
}

#[test]
fn a_draft_for_general_survives_a_restart() {
    use std::os::unix::fs::DirBuilderExt;
    let state = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
    let mut directory = std::fs::DirBuilder::new();
    directory.mode(0o700).create(&state).unwrap();
    let start = || {
        let mut a = App {
            data: grouped(),
            online: true,
            ..Default::default()
        };
        a.enable_drafts(&state);
        a.open("main".into());
        a
    };
    let mut a = start();
    tree_focus(&mut a);
    select_subject(&mut a, "notes");
    press(&mut a, Char('n'));
    a.paste("Plan a trip");
    // An earlier terminal expects exactly this shape and finds no directory.
    let saved = std::fs::read(state.join("drafts/draft-main.json")).unwrap();
    let saved: Value = serde_json::from_slice(&saved).unwrap();
    assert_eq!(
        saved["recipient"],
        json!(["projects/create", {"general":true}])
    );
    let mut b = start();
    assert!(rows(&b, 120).contains("New conversation in General"));
    let (path, body) = b.request().unwrap();
    assert_eq!(path, "projects/create");
    assert_eq!(
        body,
        json!({"general":true,"text":"Plan a trip","requestId":body["requestId"]})
    );
    std::fs::remove_dir_all(state).unwrap();
}
