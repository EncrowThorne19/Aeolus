//! One line of text in an overlay.
use super::Editor;
use ratatui::crossterm::event::{KeyCode, KeyEvent, KeyModifiers as M};
use ratatui_textarea::{CursorMove, TextArea};

pub(crate) struct Field(Editor);

/// Pasted line breaks and other control characters become spaces.
fn one_line(text: &str) -> String {
    text.replace("\r\n", " ").replace(char::is_control, " ")
}

impl Field {
    pub(super) fn new(text: &str) -> Self {
        let mut area = Editor::new(vec![one_line(text)]);
        area.move_cursor(CursorMove::End);
        Self(area)
    }
    pub(crate) fn text(&self) -> &str {
        &self.0.lines()[0]
    }
    pub(crate) fn area(&self) -> &TextArea<'static> {
        &self.0
    }
    /// A key that edits the line or moves in it.
    pub(super) fn key(&mut self, k: KeyEvent) {
        let breaks = k.code == KeyCode::Enter
            || k.modifiers.contains(M::CONTROL) && k.code == KeyCode::Char('m');
        if !breaks {
            self.0.input(k);
        }
    }
    pub(super) fn paste(&mut self, text: &str) {
        self.0.insert_str(one_line(text));
    }
}
