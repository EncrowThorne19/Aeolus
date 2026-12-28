//! Where a new conversation works: a line to search or type a path, and
//! below it the known projects or the matching folders.
use super::{App, clear_overlay, field, head_cells, panel, projects::ends, tail_cells};
use crate::i18n::tr;
use crate::theme::*;
use crate::transcript::sanitize;
use ratatui::{prelude::*, widgets::Paragraph};

/// Returns the place of the typed text.
pub(super) fn draw(f: &mut Frame, app: &App, middle: Rect) -> Option<Position> {
    let p = app.places.as_ref()?;
    let rect = middle.centered(Constraint::Max(72), Constraint::Max(16));
    let block = panel(tr(crate::shell::PLACES), true).title_bottom(
        Line::from(tr(" Enter choose · Tab complete · Esc close ").fg(MUTED)).right_aligned(),
    );
    let inner = block.inner(rect).inner(Margin::new(1, 0));
    clear_overlay(f, rect);
    f.render_widget(block, rect);
    let [line, note, list] = Layout::vertical([
        Constraint::Length(1),
        Constraint::Length(1),
        Constraint::Min(0),
    ])
    .areas(inner);
    let width = usize::from(list.width);
    let choices = app.place_choices();
    let message = if let Some(text) = p.note.as_deref().or(p.refused()) {
        head_cells(&sanitize(text), width).fg(DANGER)
    } else if p.loading() {
        tr("Loading…").fg(MUTED)
    } else if p.truncated() {
        tr("Not all folders are listed. Type more of the path.").fg(WARN)
    } else {
        "".into()
    };
    f.render_widget(Line::from(message), note);
    let page = usize::from(list.height).max(1);
    let top = p.selected.map_or(0, |at| (at + 1).saturating_sub(page));
    let rows = choices.iter().enumerate().skip(top).take(page);
    let rows: Vec<_> = rows
        .map(|(at, choice)| {
            let name = head_cells(&sanitize(&choice.name), width);
            // The name comes first, then as much of the path as fits.
            let room = width.saturating_sub(Line::from(name.as_str()).width() + 2);
            let path = choice.path.as_deref().filter(|_| !p.typed_path());
            let path = path.map(|path| tail_cells(&sanitize(path), room).fg(MUTED));
            let row = ends(vec![name.fg(FG)], path.into_iter().collect(), width);
            if p.selected == Some(at) {
                row.bg(SELECT).bold()
            } else {
                row
            }
        })
        .collect();
    f.render_widget(Paragraph::new(rows), list);
    let caret = field(f, p.input.area(), line);
    if p.input.text().is_empty() {
        f.render_widget(tr("Search a project or type a path").fg(MUTED), line);
    }
    caret
}
