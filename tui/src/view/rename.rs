//! The name of a conversation: one line of text, and below the name that a
//! user gave the choice of an automatic one.
use super::{App, clear_overlay, field, panel};
use crate::i18n::tr;
use crate::theme::*;
use crate::transcript::sanitize;
use ratatui::{
    prelude::*,
    widgets::{Paragraph, Wrap},
};

/// Returns the place of the typed text.
pub(super) fn draw(f: &mut Frame, app: &App, middle: Rect) -> Option<Position> {
    let r = app.rename.as_ref()?;
    let choice = app.named_by_hand();
    let rows = 3 + u16::from(choice) + if r.note.is_some() { 4 } else { 0 };
    let rect = middle.centered(Constraint::Max(72), Constraint::Max(rows));
    let hint = if choice {
        tr(" Enter save · Tab switch · Esc close ")
    } else {
        tr(" Enter save · Esc close ")
    };
    let block = panel(tr(crate::shell::RENAME), true)
        .title_bottom(Line::from(hint.fg(MUTED)).right_aligned());
    let inner = block.inner(rect).inner(Margin::new(1, 0));
    clear_overlay(f, rect);
    f.render_widget(block, rect);
    let [name, automatic, note] = Layout::vertical([
        Constraint::Length(1),
        Constraint::Length(choice.into()),
        Constraint::Min(0),
    ])
    .areas(inner);
    let chosen = |row: bool| {
        if row {
            Style::new().bg(SELECT).bold()
        } else {
            Style::new().fg(MUTED)
        }
    };
    f.render_widget(
        Line::from(tr("Use an automatic name")).style(chosen(r.automatic)),
        automatic,
    );
    if let Some(text) = &r.note {
        let text = vec![Line::default(), sanitize(text).fg(DANGER).into()];
        f.render_widget(Paragraph::new(text).wrap(Wrap { trim: false }), note);
    }
    f.buffer_mut().set_style(name, chosen(!r.automatic));
    let caret = field(f, r.name.area(), name);
    caret.filter(|_| !r.automatic)
}
