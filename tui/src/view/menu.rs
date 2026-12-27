//! The actions of the selected row in Subjects, each with its key.
use super::{App, clear_overlay, head_cells, panel, projects::ends};
use crate::i18n::tr;
use crate::shell::Action;
use crate::theme::*;
use crate::transcript::sanitize;
use ratatui::{prelude::*, widgets::Paragraph};

pub(super) fn draw(f: &mut Frame, app: &App, middle: Rect) {
    let (entries, selected) = app.menu_entries();
    let rows = u16::try_from(entries.len() + 2).unwrap_or(u16::MAX);
    let rect = middle.centered(Constraint::Max(44), Constraint::Max(rows));
    // The borders and the blanks around the title.
    let title = usize::from(rect.width.saturating_sub(4));
    let block = panel(&head_cells(&sanitize(&app.menu_title()), title), true)
        .title_bottom(Line::from(tr(" Enter choose · Esc close ").fg(MUTED)).right_aligned());
    let inner = block.inner(rect);
    let width = usize::from(inner.width);
    let page = usize::from(inner.height).max(1);
    let lines: Vec<_> = entries
        .iter()
        .enumerate()
        .skip((selected + 1).saturating_sub(page))
        .take(page)
        .map(|(at, entry)| {
            let color = if entry.action == Action::Delete {
                DANGER
            } else {
                FG
            };
            let label = format!(" {}", entry.label).fg(color);
            let row = ends(
                vec![label],
                vec![format!("{} ", entry.hint).fg(MUTED)],
                width,
            );
            if at == selected {
                row.bg(SELECT).bold()
            } else {
                row
            }
        })
        .collect();
    clear_overlay(f, rect);
    f.render_widget(Paragraph::new(lines).block(block), rect);
}
