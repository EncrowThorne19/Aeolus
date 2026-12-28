//! The actions of the selected row. `m` in the Subjects panel lists what the
//! keys of the panel do for this row right now. An entry runs the same code
//! as its key, with the same confirmation.
use super::{ARCHIVED, App, Focus, is_heading, settings::Delegation};
use crate::i18n::tr;
use ratatui::crossterm::event::{KeyCode, KeyEvent, KeyEventKind, KeyModifiers as M};

/// The overlay name. Its title is the one of the row.
pub(crate) const OVERLAY: &str = "Menu";

#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) enum Action {
    Open,
    Rename,
    Delegation,
    Settings,
    Read,
    Stop,
    Create,
    Fold,
    Archive,
    Delete,
}

pub(crate) struct Entry {
    pub action: Action,
    pub label: &'static str,
    /// The key of the panel, or the value of a switch that has none.
    pub hint: &'static str,
}

pub(crate) struct Menu {
    pub row: String,
    /// The selected entry. Entries come and go with the snapshot.
    selected: Action,
}

impl App {
    /// `m` in Subjects.
    pub(super) fn open_menu(&mut self) {
        if self.list.tree_changed {
            self.info = tr("Subject changed. Select the item again.").into();
            self.list.tree_changed = false;
            return;
        }
        let Some(row) = self.selected_row() else {
            return;
        };
        let entries = self.entries(&row);
        self.info.clear();
        self.menu = Some(Menu {
            row,
            selected: entries[0].action,
        });
        self.overlay = OVERLAY.into();
    }

    /// Every row has at least one entry.
    fn entries(&self, row: &str) -> Vec<Entry> {
        let archived = self.archived_subject(row).is_some();
        let heading = is_heading(row);
        let listed = !heading && !archived && row != "main";
        let folded = if row == ARCHIVED {
            !self.archive.open
        } else {
            self.folds.contains(row)
        };
        let off = self.delegation_off(row);
        let switch = off || self.delegation(row) != Delegation::Unavailable;
        let configure = listed && self.supports_configure();
        let create = self.new_here_target().is_some();
        let unread = !archived && self.counts(Some(row)).1 > 0;
        [
            (!heading, Action::Open, tr("Open"), "Enter"),
            (
                listed && self.supports_rename(),
                Action::Rename,
                tr("Rename"),
                "r",
            ),
            (
                configure && switch,
                Action::Delegation,
                tr("Delegation on/off"),
                if off { tr("Off") } else { tr("On") },
            ),
            (
                configure,
                Action::Settings,
                tr("Conversation settings"),
                "c",
            ),
            (
                unread && self.supports_disposition(),
                Action::Read,
                tr("Mark as read"),
                "i",
            ),
            (listed && self.can_stop(row), Action::Stop, tr("Stop"), "x"),
            (
                listed && create,
                Action::Create,
                tr("New conversation in this project"),
                "n",
            ),
            (
                heading && create,
                Action::Create,
                tr("New conversation here"),
                "n",
            ),
            (
                heading,
                Action::Fold,
                if folded { tr("Unfold") } else { tr("Fold") },
                "z",
            ),
            (
                archived && self.supports_archive(),
                Action::Archive,
                tr("Restore"),
                "a",
            ),
            (
                listed && self.supports_archive(),
                Action::Archive,
                tr("Archive"),
                "a",
            ),
            (
                (listed || archived) && self.supports_delete(),
                Action::Delete,
                tr("Delete"),
                "d",
            ),
        ]
        .into_iter()
        .filter(|(shown, ..)| *shown)
        .map(|(_, action, label, hint)| Entry {
            action,
            label,
            hint,
        })
        .collect()
    }

    /// The entries of the open menu and the selected one.
    pub(crate) fn menu_entries(&self) -> (Vec<Entry>, usize) {
        let Some(menu) = &self.menu else {
            return (vec![], 0);
        };
        let entries = self.entries(&menu.row);
        // An entry that is gone leaves the selection on the first one, which
        // changes nothing.
        let at = entries.iter().position(|e| e.action == menu.selected);
        (entries, at.unwrap_or(0))
    }

    /// The name above the menu.
    pub(crate) fn menu_title(&self) -> String {
        let row = self.menu.as_ref().map_or("", |menu| &menu.row);
        if row == ARCHIVED {
            return tr("Archived").into();
        }
        let mut headings = self.projects().into_iter().filter_map(|p| p.heading);
        if let Some(heading) = headings.find(|h| h.id == row) {
            return heading.name;
        }
        let archived = self.archived_subject(row).map(|s| &s["title"]);
        let title = archived.and_then(|title| title.as_str());
        title.unwrap_or_else(|| self.title(row)).into()
    }

    pub(super) fn menu_key(&mut self, k: KeyEvent) {
        if !(k.modifiers - M::SHIFT).is_empty() {
            return;
        }
        let (entries, at) = self.menu_entries();
        let pressed = k.kind == KeyEventKind::Press;
        let next = match k.code {
            KeyCode::Down | KeyCode::Char('j') => (at + 1).min(entries.len().saturating_sub(1)),
            KeyCode::Up | KeyCode::Char('k') => at.saturating_sub(1),
            KeyCode::Esc | KeyCode::Char('q') => return self.close_menu(),
            KeyCode::Enter if pressed => return self.run_entry(entries.get(at)),
            KeyCode::Char(c) if pressed => {
                let key = c.to_string();
                if let Some(entry) = entries.iter().find(|e| e.hint == key) {
                    self.run_entry(Some(entry));
                }
                return;
            }
            _ => return,
        };
        if let (Some(menu), Some(entry)) = (self.menu.as_mut(), entries.get(next)) {
            menu.selected = entry.action;
        }
    }

    fn close_menu(&mut self) {
        self.menu = None;
        self.overlay.clear();
    }

    /// The selected row of the panel is still the one of the menu.
    fn run_entry(&mut self, entry: Option<&Entry>) {
        self.close_menu();
        match entry.map(|e| e.action) {
            Some(Action::Open) => self.tree_action(false),
            Some(Action::Rename) => self.open_rename(),
            Some(Action::Delegation) => {
                // The dialog shows whether the change was accepted.
                self.open_settings();
                self.toggle_delegation();
            }
            Some(Action::Settings) => self.open_settings(),
            Some(Action::Read) => self.tree_action(true),
            Some(Action::Stop) => self.tree_stop(None),
            Some(Action::Create) => self.new_here(),
            Some(Action::Fold) => self.fold_key(),
            Some(Action::Archive) => self.archive_key(),
            Some(Action::Delete) => self.open_deletion(),
            None => {}
        }
    }

    /// Follow the snapshot. A row that is gone has no actions, and the next
    /// one must not inherit them.
    pub(super) fn check_menu(&mut self) {
        let Some(menu) = &self.menu else {
            return;
        };
        let here = self.focus == Focus::Tree && self.selected_row().as_ref() == Some(&menu.row);
        if !here {
            self.menu = None;
            if self.overlay == OVERLAY {
                self.overlay.clear();
                self.info = tr("Subject changed. Select the item again.").into();
                self.list.tree_changed = false;
            }
        }
    }
}
