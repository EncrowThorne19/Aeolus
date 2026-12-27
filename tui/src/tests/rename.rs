//! `r` in Subjects: the name of a conversation.
use super::projects::{grouped, list, next_seq};
use super::*;

fn text(a: &App) -> &str {
    a.rename.as_ref().unwrap().name.text()
}

fn note(a: &App) -> &str {
    let r = a.rename.as_ref().unwrap();
    r.note.as_deref().unwrap_or_default()
}

/// Replace the line.
fn retype(a: &mut App, name: &str) {
    while !text(a).is_empty() {
        press(a, Backspace);
    }
    for c in name.chars() {
        press(a, Char(c));
    }
}

fn open(a: &mut App, id: &str) {
    select_subject(a, id);
    press(a, Char('r'));
    assert_eq!(a.overlay, "Rename");
}

#[test]
fn a_name_is_sent_once_and_kept_when_it_fails() {
    if let Some(requests) = loopback("rename::a_name_is_sent_once_and_kept_when_it_fails") {
        let routes: Vec<_> = requests.iter().map(|(r, _)| r.as_str()).collect();
        assert_eq!(
            routes,
            [
                "mark/refused-here",
                "mark/saved",
                "subjects/quiet/rename",
                "mark/reject",
                "subjects/quiet/rename",
                "subjects/quiet/rename",
                "mark/drop",
                "subjects/parser/rename",
                "subjects/parser/rename",
                "mark/drop",
                "subjects/parser/rename",
                "subjects/parser/rename",
                "mark/drop",
                "subjects/lexer/rename",
                "subjects/lexer/rename",
                "mark/end"
            ]
        );
        let bodies: Vec<_> = requests
            .iter()
            .filter(|(r, _)| r.ends_with("/rename"))
            .map(|(_, b)| b.clone())
            .collect();
        let mut ids = vec![];
        for body in &bodies {
            assert_eq!(body.as_object().unwrap().len(), 2, "{body}");
            let id = body["requestId"].as_str().unwrap();
            assert!(uuid::Uuid::parse_str(id).is_ok());
            ids.push(id);
        }
        let names: Vec<_> = bodies.iter().map(|b| b["title"].clone()).collect();
        assert_eq!(
            names[..7],
            [
                "Newer idea",
                "Taken name",
                "Taken name",
                "Lost",
                "Lost",
                "First",
                "Second"
            ]
        );
        // The daemon refused the first one, so the next is a new request.
        assert_ne!(ids[1], ids[2]);
        // Nobody knows about a lost one, so the same name repeats it.
        assert_eq!(bodies[3], bodies[4]);
        assert_ne!(ids[5], ids[6]);
        assert_eq!(bodies[7]["automatic"], true);
        assert_eq!(bodies[7], bodies[8]);
        return;
    }
    let mut a = list(grouped());
    mark("refused-here");
    open(&mut a, "quiet");
    assert_eq!(text(&a), "Old idea");
    retype(&mut a, "   ");
    press(&mut a, Enter);
    assert_eq!(note(&a), "Type a name.");
    assert_eq!(a.overlay, "Rename");
    a.disconnected();
    retype(&mut a, "Newer idea");
    press(&mut a, Enter);
    assert_eq!(note(&a), "Offline. Nothing was changed.");
    assert_eq!(text(&a), "Newer idea");
    a.online = true;
    // A held key repeats without a new decision.
    a.key(KeyEvent::new_with_kind(
        Enter,
        KeyModifiers::NONE,
        KeyEventKind::Repeat,
    ));
    assert_eq!(a.overlay, "Rename");

    mark("saved");
    press(&mut a, Enter);
    assert!(a.overlay.is_empty() && a.rename.is_none());
    assert_eq!(a.info, "Renamed · Newer idea");
    assert_eq!(
        a.title("quiet"),
        "Old idea",
        "only a snapshot changes the row"
    );

    open(&mut a, "quiet");
    retype(&mut a, "Taken name");
    mark("reject");
    press(&mut a, Enter);
    assert_eq!(note(&a), "Delegation cannot change now");
    assert_eq!(text(&a), "Taken name");
    assert!(rows(&a, 80).contains("Delegation cannot change now"));
    press(&mut a, Enter);
    assert!(a.overlay.is_empty());

    open(&mut a, "parser");
    retype(&mut a, "Lost");
    mark("drop");
    press(&mut a, Enter);
    assert!(note(&a).starts_with("Not confirmed. Press Enter to send the same request again."));
    assert_eq!(text(&a), "Lost");
    press(&mut a, Enter);
    assert!(a.overlay.is_empty());

    open(&mut a, "parser");
    retype(&mut a, "First");
    mark("drop");
    press(&mut a, Enter);
    retype(&mut a, "Second");
    press(&mut a, Enter);
    assert!(a.overlay.is_empty());

    // The choice below the line leaves the text alone and needs none.
    open(&mut a, "lexer");
    retype(&mut a, "");
    press(&mut a, Enter);
    assert_eq!(note(&a), "Type a name or choose an automatic one.");
    press(&mut a, Tab);
    press(&mut a, Char('z'));
    a.paste("ignored");
    assert!(text(&a).is_empty());
    mark("drop");
    press(&mut a, Enter);
    assert!(note(&a).starts_with("Not confirmed."));
    press(&mut a, Enter);
    assert_eq!(a.info, "Aeolus names this conversation again.");
    assert!(a.overlay.is_empty());

    open(&mut a, "lexer");
    press(&mut a, Esc);
    assert!(a.overlay.is_empty() && a.rename.is_none() && a.focus == Focus::Tree);
    mark("end");
}

#[test]
fn a_name_is_one_line_and_stays_while_the_list_changes() {
    let mut a = list(grouped());
    open(&mut a, "parser");
    // Keys of the list are text here.
    retype(&mut a, "dq x");
    a.paste("one\r\ntwo\nthree\tfour");
    a.key(KeyEvent::new(Enter, KeyModifiers::ALT));
    assert_eq!(a.rename.as_ref().unwrap().name.area().lines().len(), 1);
    let mut next = next_seq(&a);
    next["subjects"][4]["title"] = json!("From another client");
    a.update_snapshot(next);
    assert_eq!(text(&a), "dq xone two three four");
    assert_eq!(a.editor().lines(), [""]);
    let mut next = next_seq(&a);
    next["subjects"].as_array_mut().unwrap().pop();
    a.update_snapshot(next);
    assert!(a.overlay.is_empty() && a.rename.is_none());
    assert_eq!(a.info, "Conversation removed from the subject list");
}

#[test]
fn only_a_name_of_the_user_can_become_automatic() {
    let choice = "Use an automatic name";
    for naming in [json!("generated"), json!("awaiting"), Value::Null] {
        let mut data = grouped();
        data["subjects"][2]["naming"] = naming;
        let mut a = list(data);
        open(&mut a, "quiet");
        let shown = rows(&a, 80);
        assert!(!shown.contains(choice), "{shown}");
        assert!(shown.contains(" Enter save · Esc close "), "{shown}");
        for key in [Tab, BackTab, Up, Down] {
            press(&mut a, key);
            assert!(!a.rename.as_ref().unwrap().automatic);
        }
        press(&mut a, Char('s'));
        assert_eq!(text(&a), "Old ideas");
        // Another client gives it a name while the dialog is open.
        let mut next = next_seq(&a);
        next["subjects"][2]["naming"] = json!("manual");
        a.update_snapshot(next);
        assert!(rows(&a, 80).contains(choice));
        press(&mut a, Tab);
        assert!(a.rename.as_ref().unwrap().automatic);
        // It becomes automatic elsewhere. Enter must not save the text now.
        let mut next = next_seq(&a);
        next["subjects"][2]["naming"] = json!("ready");
        a.update_snapshot(next);
        assert!(a.overlay.is_empty() && a.rename.is_none());
        assert_eq!(a.info, "Aeolus names this conversation again.");
    }
}

#[test]
fn only_a_listed_conversation_has_a_name_to_change() {
    let mut data = grouped();
    data["inbox"]
        .as_array_mut()
        .unwrap()
        .push(json!({"id":"m","subject":"main","kind":"unread","text":"Ready"}));
    let mut a = list(data.clone());
    press(&mut a, Char('k'));
    a.archive.open = true;
    for row in ["project:/work/parser", "archived", "mine", "main"] {
        select_subject(&mut a, row);
        assert!(!bottom(&a, 200).contains("r rename"), "{row}");
        press(&mut a, Char('r'));
        assert!(a.overlay.is_empty() && a.rename.is_none(), "{row}");
    }
    assert_eq!(a.info, "The console cannot be renamed.");
    select_subject(&mut a, "parser");
    assert!(bottom(&a, 200).contains("r rename"));
    // A row that took the place of the selected one is not renamed.
    let mut next = next_seq(&a);
    next["subjects"].as_array_mut().unwrap().pop();
    a.update_snapshot(next);
    press(&mut a, Char('r'));
    assert!(a.overlay.is_empty());
    assert_eq!(a.info, "Subject changed. Select the item again.");
    press(&mut a, Char('r'));
    assert_eq!(a.overlay, "Rename");

    data["features"]["subjects"] = json!(["configure"]);
    let mut a = list(data);
    select_subject(&mut a, "parser");
    assert!(!bottom(&a, 200).contains("r rename"));
    press(&mut a, Char('r'));
    assert!(a.overlay.is_empty());
    assert_eq!(a.info, "Update the daemon to rename conversations.");
}

#[test]
fn the_dialog_shows_the_line_its_cursor_and_the_choice() {
    let long = "重写解析器并补充所有边界情况的测试".repeat(4);
    for language in [None, Some("zh-CN")] {
        for width in [60, 80, 140] {
            crate::i18n::select(language);
            let mut a = list(grouped());
            open(&mut a, "parser");
            let (_, caret) = caret_frame(&a, width, 24);
            let shown = rows(&a, width);
            retype(&mut a, &long);
            let (b, end) = caret_frame(&a, width, 24);
            press(&mut a, Tab);
            let (_, choice) = caret_frame(&a, width, 24);
            crate::i18n::select(None);
            assert!(shown.contains("Fix the parser"), "{shown}");
            let automatic = if language.is_some() {
                "使用自动名称"
            } else {
                "Use an automatic name"
            };
            // The buffer has a blank behind each wide character.
            let packed = |text: &str| text.replace(' ', "");
            assert!(packed(&shown).contains(&packed(automatic)), "{shown}");
            // The caret follows the text and stays inside the frame, which
            // has a border and a blank cell on each side.
            let (x, y) = caret.unwrap();
            let start = x - "Fix the parser".len() as u16;
            let last = start + width.min(72) - 5;
            assert_eq!(b[(start - 2, y)].symbol(), "│");
            assert_eq!(b[(last + 2, y)].symbol(), "│");
            let (x, line) = end.unwrap();
            assert!(line == y && x > last - 4 && x <= last, "{x} {last}");
            assert_eq!(choice, None);
        }
    }
}
