//! The projects in Subjects: grouping, order, folding and the two lines of a
//! conversation.
use super::*;

const HOUR: u64 = 60 * 60 * 1000;

/// What a daemon with projects sends. The parser waits for the user, the
/// lexer runs, and the notes belong to General.
pub(super) fn grouped() -> Value {
    let now = crate::transcript::now_ms();
    json!({
      "throughSeq":10,
      "mainstage":true,
      "delegationAvailable":true,
      "features":{
        "subjects":["configure","delete","archive","restore","rename"],
        "inbox":["ignore","restore"],"projects":["general","directories"]},
      "profiles":[{"adapter":"codex","levels":[]}],
      "subjects":[
        {"id":"notes","title":"Shopping list","cwd":"/data/general/one","key":"/data/general/one",
         "general":true,"last":{"at":now - 60_000,"text":"Three things are left."}},
        {"id":"docs","title":"Write the guide","cwd":"/work/site/docs","key":"/work/site",
         "last":{"at":now - 5 * HOUR,"text":"The guide covers **setup** now."}},
        {"id":"quiet","title":"Old idea","cwd":"/work/parser","key":"/work/parser",
         "naming":"generated",
         "last":{"at":now - 2 * HOUR,"text":"Nothing to change."}},
        {"id":"lexer","title":"Speed up the lexer","cwd":"/work/parser","key":"/work/parser",
         "delegation":"off","naming":"manual","last":{"at":now - 48 * HOUR}},
        {"id":"parser","title":"Fix the parser","cwd":"/work/parser","key":"/work/parser",
         "naming":"manual",
         "last":{"at":now - 72 * HOUR,"text":"Done."}}],
      "archived":[{"id":"mine","title":"Mine","cwd":"/work/mine","key":"/work/mine",
        "at":now - HOUR,"reason":"user","lastActivity":now - HOUR}],
      "inbox":[
        {"id":"q","subject":"parser","kind":"question","questionId":"q1","text":"Which grammar?"},
        {"id":"u","subject":"docs","kind":"unread","text":"The guide covers setup now."}],
      "runs":[
        {"id":"rl","subject":"lexer","status":"running","attempt":"l1",
         "activity":{"current":{"tool":"bash","label":"cargo bench","at":now}}}]
    })
}

pub(super) fn list(data: Value) -> App {
    let mut a = app(data);
    tree_focus(&mut a);
    a
}

/// The panel without its borders, one string for each line, padded to the
/// full width in cells.
fn panel(app: &App, width: u16) -> Vec<String> {
    let mut t = Terminal::new(TestBackend::new(width, 40)).unwrap();
    t.draw(|f| view::render(f, app)).unwrap();
    let buffer = t.backend().buffer();
    let end = if width < 100 { 33 } else { 31 };
    let mut lines = vec![];
    for y in 2..35 {
        assert_eq!(buffer[(0, y)].symbol(), "│", "line {y}");
        assert_eq!(buffer[(end, y)].symbol(), "│", "line {y}");
        let mut line = String::new();
        let mut x = 1;
        while x < end {
            let symbol = buffer[(x, y)].symbol();
            line.push_str(symbol);
            x += unicode_width::UnicodeWidthStr::width(symbol).max(1) as u16;
        }
        assert_eq!(x, end, "a glyph crosses the border: {line}");
        lines.push(line);
    }
    while lines.last().is_some_and(|line| line.trim().is_empty()) {
        lines.pop();
    }
    lines
}

pub(super) fn next_seq(a: &App) -> Value {
    let mut next = a.data.clone();
    next["throughSeq"] = json!(next["throughSeq"].as_u64().unwrap() + 1);
    next
}

fn subject<'a>(data: &'a mut Value, id: &str) -> &'a mut Value {
    let subjects = data["subjects"].as_array_mut().unwrap();
    subjects.iter_mut().find(|s| s["id"] == id).unwrap()
}

#[test]
fn projects_follow_the_users_newest_message_and_general_comes_last() {
    let mut a = list(grouped());
    let order = [
        "project:/work/parser",
        "parser",
        "lexer",
        "quiet",
        "project:/work/site",
        "docs",
        "project:general",
        "notes",
        "archived",
    ];
    assert_eq!(a.tree(), order);
    // Model output and a new title move nothing. A message of the user does.
    let mut next = next_seq(&a);
    subject(&mut next, "docs")["last"]["text"] = json!("Another conclusion.");
    a.update_snapshot(next.clone());
    assert_eq!(a.tree(), order);
    next["throughSeq"] = json!(20);
    subject(&mut next, "docs")["last"]["at"] = json!(crate::transcript::now_ms());
    a.update_snapshot(next.clone());
    assert_eq!(a.tree()[..2], ["project:/work/site", "docs"]);
    // The console stands above the projects while it has a notice.
    next["throughSeq"] = json!(21);
    next["inbox"]
        .as_array_mut()
        .unwrap()
        .push(json!({"id":"m","subject":"main","kind":"unread","text":"Ready"}));
    a.update_snapshot(next);
    assert_eq!(a.tree()[0], "main");
}

#[test]
fn waiting_work_stands_between_questions_and_quiet_conversations() {
    let mut data = json!({
      "subjects":[
        {"id":"tie","title":"Tie","cwd":"/p"},
        {"id":"old","title":"Old","cwd":"/p","last":{"at":100}},
        {"id":"new","title":"New","cwd":"/p","last":{"at":300}},
        {"id":"same","title":"Same","cwd":"/p","last":{"at":300}},
        {"id":"quota","title":"Quota","cwd":"/p","last":{"at":50}},
        {"id":"muted","title":"Muted","cwd":"/p","last":{"at":60}},
        {"id":"asks","title":"Asks","cwd":"/p","last":{"at":10}},
        {"id":"tie2","title":"Tie two","cwd":"/p"}],
      "runs":[
        {"id":"r1","subject":"quota","status":"waiting_quota"},
        {"id":"r2","subject":"muted","status":"waiting"}],
      "inbox":[
        {"id":"q","subject":"asks","kind":"question","questionId":"q"},
        {"id":"m","subject":"muted","kind":"question","questionId":"m","muted":true}]
    });
    let a = app(data.clone());
    assert_eq!(
        a.tree()[1..],
        [
            "asks", "muted", "quota", "new", "same", "old", "tie", "tie2"
        ]
    );
    // The snapshot decides between projects without a time as well.
    for (i, s) in data["subjects"]
        .as_array_mut()
        .unwrap()
        .iter_mut()
        .enumerate()
    {
        s["cwd"] = json!(format!("/p{i}"));
        s.as_object_mut().unwrap().remove("last");
    }
    let a = app(data);
    let expected: Vec<_> = (0..8).map(|i| format!("project:/p{i}")).collect();
    let headings: Vec<_> = a
        .tree()
        .into_iter()
        .filter(|row| row.starts_with("project:"))
        .collect();
    assert_eq!(headings, expected);
}

#[test]
fn each_conversation_has_its_state_and_its_label_at_the_right_edge() {
    let a = list(grouped());
    let shown = panel(&a, 140);
    assert_eq!(
        shown,
        [
            " ?1  1 unread  ▶1             ",
            " ▾ parser 3                   ",
            "   Fix the parser          ? 1",
            "   Which grammar? Can delegate",
            "   Speed up the lexer        ●",
            "   cargo bench   No delegation",
            "   Old idea                 2h",
            "   Nothing to ch… Can delegate",
            " ▾ site 1                     ",
            "   Write the guide    1 unread",
            "   The guide cov… Can delegate",
            " ▾ General 1                  ",
            "   Shopping list            1m",
            "   Three things … Can delegate",
            " ▸ Archived 1                 ",
        ]
    );
}

#[test]
fn the_line_with_the_totals_leaves_out_zeros_and_fits() {
    let mut a = list(grouped());
    a.data["runs"] = json!([]);
    assert_eq!(panel(&a, 140)[0].trim_end(), " Needs you 1  Unread 1");
    // The narrow overlay has two more cells.
    crate::i18n::select(Some("zh-CN"));
    a.data["runs"] = grouped()["runs"].clone();
    let chinese = panel(&a, 140)[0].trim_end().to_owned();
    crate::i18n::select(None);
    assert_eq!(chinese, " 待处理 1  未读 1  运行中 1");
    a.data["inbox"] = json!([]);
    assert_eq!(panel(&a, 140)[0].trim_end(), " Running 1");
    a.data["runs"] = json!([]);
    assert_eq!(panel(&a, 140)[0].trim_end(), " ▾ parser 3");
}

#[test]
fn a_folded_project_keeps_its_rows_and_says_what_waits_inside() {
    let mut a = list(grouped());
    select_subject(&mut a, "project:/work/parser");
    assert!(bottom(&a, 160).contains("Enter fold/expand"));
    press(&mut a, Enter);
    assert_eq!(a.tree()[a.selected], "project:/work/parser");
    assert_eq!(a.tree()[1], "project:/work/site");
    let shown = panel(&a, 140);
    assert_eq!(shown[1], " ▸ parser 3              ? 1 ●");
    // Something new inside shows at once.
    let mut next = next_seq(&a);
    next["inbox"].as_array_mut().unwrap().push(
        json!({"id":"q2","subject":"quiet","kind":"question","questionId":"q2","text":"Keep it?"}),
    );
    next["inbox"]
        .as_array_mut()
        .unwrap()
        .push(json!({"id":"u2","subject":"lexer","kind":"unread","text":"Faster"}));
    a.update_snapshot(next);
    assert_eq!(a.tree()[a.selected], "project:/work/parser");
    assert!(!a.list.tree_changed);
    assert!(panel(&a, 140)[1].ends_with(" ? 2 1 unread ●"));
    // The fold outlives the panel. The row keys do nothing on a heading.
    press(&mut a, Char('q'));
    tree_focus(&mut a);
    assert_eq!(a.tree()[a.selected], "project:/work/parser");
    for key in ['a', 'd', 'c', 'x', 'i'] {
        press(&mut a, Char(key));
        assert!(a.overlay.is_empty() && a.take_archive().is_none(), "{key}");
        assert!(a.take_deletion().is_none() && a.take_disposition().is_none());
        assert!(a.pending_stop.is_none() && a.focus == Focus::Tree);
    }
    press(&mut a, Enter);
    assert_eq!(a.tree()[1..4], ["quiet", "parser", "lexer"]);
    // z folds from any row below the heading, General too.
    for (row, heading) in [
        ("lexer", "project:/work/parser"),
        ("notes", "project:general"),
    ] {
        select_subject(&mut a, row);
        press(&mut a, Char('z'));
        assert_eq!(a.tree()[a.selected], heading);
        assert!(!a.tree().contains(&row.to_owned()));
        press(&mut a, Char('z'));
        assert!(a.tree().contains(&row.to_owned()));
    }
}

#[test]
fn the_list_opens_on_a_conversation() {
    let mut a = app(Value::Null);
    tree_focus(&mut a);
    a.update_snapshot(grouped());
    assert_eq!(a.tree()[a.selected], "parser", "the first snapshot is late");
    press(&mut a, Char('k'));
    assert_eq!(a.tree()[a.selected], "project:/work/parser");
    let next = next_seq(&a);
    a.update_snapshot(next);
    assert_eq!(a.tree()[a.selected], "project:/work/parser");
    press(&mut a, Char('q'));
    tree_focus(&mut a);
    assert_eq!(a.tree()[a.selected], "parser");
    press(&mut a, Enter);
    assert_eq!(a.current(), "parser");
}

#[test]
fn equal_names_show_what_tells_them_apart() {
    let mut data = grouped();
    for (id, key) in [("docs", "/old/parser"), ("quiet", "/work/General")] {
        subject(&mut data, id)["key"] = json!(key);
        subject(&mut data, id)["cwd"] = json!(key);
    }
    let ids = [
        "3f2a91bc-0000-4000-8000-000000000001",
        "77b0c4de-0000-4000-8000-000000000002",
    ];
    for (id, new) in ["lexer", "parser"].into_iter().zip(ids) {
        let s = subject(&mut data, id);
        s["title"] = json!("Review the parser and its tests");
        s["id"] = json!(new);
    }
    let a = list(data);
    let shown = panel(&a, 140).join("\n");
    for heading in [
        "work/parser 2",
        "old/parser 1",
        "work/General 1",
        "▾ General 1",
    ] {
        assert!(shown.contains(heading), "{heading}\n{shown}");
    }
    // The title gives way, never the ID.
    assert!(shown.contains("   Review the par… 3f2a91bc 2d"), "{shown}");
    assert!(shown.contains("   Review the par… 77b0c4de 3d"), "{shown}");
}

#[test]
fn wide_glyphs_neither_overlap_nor_cross_the_border() {
    let mut data = grouped();
    let long = "重写解析器并补充所有边界情况的测试";
    for id in ["parser", "lexer", "docs", "notes"] {
        let s = subject(&mut data, id);
        s["title"] = json!(long);
        s["last"]["text"] = json!(format!("a{long}"));
    }
    subject(&mut data, "docs")["key"] = json!(format!("/work/{long}"));
    data["inbox"][0]["text"] = json!(format!("要用哪一种{long}？"));
    for language in [None, Some("zh-CN")] {
        for width in [140, 80] {
            crate::i18n::select(language);
            let mut a = list(data.clone());
            let shown = panel(&a, width);
            for id in a.tree() {
                select_subject(&mut a, &id);
                assert_eq!(panel(&a, width).len(), shown.len());
            }
            crate::i18n::select(None);
            let cells = |line: &String| unicode_width::UnicodeWidthStr::width(line.as_str());
            let inner = if width < 100 { 32 } else { 30 };
            assert!(shown.iter().all(|line| cells(line) == inner), "{shown:#?}");
            let text = shown.join("\n");
            let (can, off) = if language.is_some() {
                (" 可委派", " 不委派")
            } else {
                (" Can delegate", " No delegation")
            };
            // Each label keeps its place behind the shortened text.
            assert_eq!(text.matches(can).count(), 4, "{text}");
            assert_eq!(text.matches(off).count(), 1, "{text}");
            assert!(shown.iter().filter(|l| l.ends_with(can)).count() == 4);
            assert!(shown[2].contains("…") && shown[2].ends_with(" ? 1"));
        }
    }
}

#[test]
fn the_selection_follows_its_conversation_when_the_projects_move() {
    let now = crate::transcript::now_ms();
    for focused in [true, false] {
        let mut a = list(grouped());
        select_subject(&mut a, "docs");
        if !focused {
            ctrl(&mut a, 'l');
            assert_eq!(a.focus, Focus::Read);
        }
        let mut next = next_seq(&a);
        subject(&mut next, "docs")["last"]["at"] = json!(now);
        subject(&mut next, "quiet")["key"] = json!("/work/site");
        a.update_snapshot(next);
        assert_eq!((a.tree()[a.selected].as_str(), a.selected), ("docs", 1));
        assert!(!a.list.tree_changed);
        // A conversation that leaves with its project hands the selection to
        // the next row, and the keys wait for a new choice.
        let mut next = next_seq(&a);
        next["subjects"]
            .as_array_mut()
            .unwrap()
            .retain(|s| s["key"] != "/work/site");
        a.update_snapshot(next);
        assert_eq!(a.tree()[a.selected], "project:/work/parser");
        assert_eq!(a.list.tree_changed, focused);
        // The last row has only the one above it.
        select_subject(&mut a, "archived");
        let mut next = next_seq(&a);
        next["archived"] = json!([]);
        a.update_snapshot(next);
        assert_eq!(a.tree()[a.selected], "notes");
    }
}

#[test]
fn an_older_daemon_is_grouped_by_directory_without_a_second_line() {
    let mut data = grouped();
    for s in data["subjects"].as_array_mut().unwrap() {
        for field in ["key", "general", "last"] {
            s.as_object_mut().unwrap().remove(field);
        }
    }
    data["features"] = json!({"inbox":["ignore","restore"]});
    data["runs"] = json!([]);
    data["inbox"] = json!([]);
    let a = list(data);
    assert_eq!(
        a.tree(),
        [
            "project:/data/general/one",
            "notes",
            "project:/work/site/docs",
            "docs",
            "project:/work/parser",
            "quiet",
            "lexer",
            "parser"
        ]
    );
    let shown: Vec<_> = panel(&a, 140)
        .iter()
        .map(|line| line.trim_end().to_owned())
        .collect();
    assert_eq!(
        shown,
        [
            " ▾ one 1",
            "   Shopping list",
            " ▾ docs 1",
            "   Write the guide",
            " ▾ parser 3",
            "   Old idea",
            "   Speed up the lexer",
            "                 No delegation",
            "   Fix the parser",
        ]
    );
}

#[test]
fn the_second_line_names_the_reason_before_the_last_conclusion() {
    let mut data = grouped();
    data["runs"] = json!([
      {"id":"a","subject":"quiet","status":"queued","blockedReason":"session"},
      {"id":"b","subject":"docs","status":"uncertain","issue":"worker_lost"},
      {"id":"c","subject":"notes","status":"delegated","attempt":"c1","child":"d"},
      {"id":"d","subject":"notes","status":"running","parent":"c","attempt":"d1"},
      {"id":"e","subject":"lexer","status":"running","attempt":"e1"}]);
    subject(&mut data, "notes")["delegation"] = json!("off");
    // Escape sequences and line breaks of a stored text never reach the pane.
    data["inbox"][0]["text"] = json!("\n\u{1b}[31m**Which**\u{1b}[0m grammar?\nThe old one?");
    let a = list(data);
    let shown = panel(&a, 140);
    let below = |title: &str| {
        let at = shown.iter().position(|line| line.contains(title)).unwrap();
        shown[at + 1]
            .split_whitespace()
            .collect::<Vec<_>>()
            .join(" ")
    };
    assert_eq!(below("Old idea"), "Waiting for s… Can delegate");
    assert_eq!(below("Write the guide"), "Needs review Can delegate");
    assert_eq!(below("Shopping list"), "Delegating Finishing jobs");
    assert_eq!(below("Speed up"), "Running No delegation");
    assert_eq!(below("Fix the parser"), "Which grammar… Can delegate");
    // The last conclusion can hold inline marks, also one without its end
    // because the daemon cut the text. The row shows the words. Code keeps
    // its marks, as in every other line of this kind.
    for (text, shown) in [
        ("Is **ok**, see [log](a.txt)", "Is ok, see log"),
        ("**All of it is bold…", "All of it is bold…"),
        ("*Run* `make`", "Run `make`"),
    ] {
        let mut data = grouped();
        data["delegationAvailable"] = json!(false);
        subject(&mut data, "quiet")["last"]["text"] = json!(text);
        let lines = panel(&list(data), 140);
        let at = lines.iter().position(|line| line.contains("Old idea"));
        assert_eq!(lines[at.unwrap() + 1].trim(), shown);
    }
}
