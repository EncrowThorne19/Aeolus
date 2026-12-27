//! Name a conversation. `r` in the Subjects panel opens one line with its
//! title. Enter sends `subjects/{id}/rename` with that name, or gives the
//! naming of a name from the user back to Aeolus. The row changes only with a
//! snapshot.
use super::{App, Focus, field::Field, is_heading, items};
use crate::{
    daemon::{self, Failure},
    i18n::tr,
};
use ratatui::crossterm::event::{KeyCode, KeyEvent, KeyEventKind};
use serde_json::{Value, json};

/// The overlay name, also its translated title.
pub(crate) const OVERLAY: &str = "Rename";

pub(crate) struct Rename {
    pub subject: String,
    pub name: Field,
    /// The choice below the line is selected.
    pub automatic: bool,
    /// Why nothing was saved.
    pub note: Option<String>,
    /// A request whose response was lost, with its `requestId`. The same
    /// choice repeats it.
    retry: Option<Value>,
}

impl App {
    /// The daemon accepts `subjects/{id}/rename`.
    pub(crate) fn supports_rename(&self) -> bool {
        items(&self.data["features"]["subjects"])
            .iter()
            .any(|v| v == "rename")
    }

    /// Whether `r` in Subjects opens the dialog for the selected row.
    pub(crate) fn can_rename(&self) -> bool {
        self.focus == Focus::Tree
            && self.supports_rename()
            && self
                .selected_row()
                .is_some_and(|id| items(&self.data["subjects"]).iter().any(|s| s["id"] == id))
    }

    /// Whether the user gave the name in the dialog. Any other one belongs to
    /// Aeolus already.
    pub(crate) fn named_by_hand(&self) -> bool {
        self.rename.as_ref().is_some_and(|r| {
            items(&self.data["subjects"])
                .iter()
                .any(|s| s["id"] == r.subject.as_str() && s["naming"] == "manual")
        })
    }

    /// `r` in Subjects.
    pub(super) fn open_rename(&mut self) {
        if self.list.tree_changed {
            self.info = tr("Subject changed. Select the item again.").into();
            self.list.tree_changed = false;
            return;
        }
        let Some(id) = self.selected_row() else {
            return;
        };
        if is_heading(&id) || self.archived_subject(&id).is_some() {
            return;
        }
        let refused = if id == "main" {
            "The console cannot be renamed."
        } else if !self.supports_rename() {
            "Update the daemon to rename conversations."
        } else {
            self.info.clear();
            self.rename = Some(Rename {
                name: Field::new(self.title(&id)),
                subject: id,
                automatic: false,
                note: None,
                retry: None,
            });
            self.overlay = OVERLAY.into();
            return;
        };
        self.info = tr(refused).into();
    }

    pub(super) fn rename_key(&mut self, k: KeyEvent) {
        let choice = self.named_by_hand();
        let Some(r) = self.rename.as_mut() else {
            return self.overlay.clear();
        };
        match k.code {
            KeyCode::Esc => {
                self.rename = None;
                self.overlay.clear();
            }
            KeyCode::Tab | KeyCode::BackTab | KeyCode::Up | KeyCode::Down => {
                r.automatic = choice && !r.automatic;
            }
            KeyCode::Enter if k.kind == KeyEventKind::Press => self.send_name(),
            _ if !r.automatic => r.name.key(k),
            _ => {}
        }
    }

    fn send_name(&mut self) {
        let choice = self.named_by_hand();
        let Some(r) = self.rename.as_mut() else {
            return;
        };
        let name = r.name.text().trim().to_owned();
        if name.is_empty() && !r.automatic {
            r.note = Some(
                if choice {
                    tr("Type a name or choose an automatic one.")
                } else {
                    tr("Type a name.")
                }
                .into(),
            );
            return;
        }
        if !self.online {
            r.note = Some(tr("Offline. Nothing was changed.").into());
            return;
        }
        let mut body = if r.automatic {
            json!({"automatic": true})
        } else {
            json!({"title": name})
        };
        // Only the same choice may repeat a request without an answer.
        let retry = r.retry.take();
        body["requestId"] = retry
            .filter(|sent| sent["title"] == body["title"] && sent["automatic"] == body["automatic"])
            .map_or_else(
                || json!(uuid::Uuid::new_v4().to_string()),
                |sent| sent["requestId"].clone(),
            );
        match daemon::request(
            &format!("subjects/{}/rename", r.subject),
            Some(body.clone()),
        ) {
            Ok(_) => {
                self.info = if r.automatic {
                    tr("Aeolus names this conversation again.").into()
                } else {
                    format!("{} · {name}", tr("Renamed"))
                };
                self.rename = None;
                self.overlay.clear();
            }
            Err(Failure::Rejected(e)) => r.note = Some(super::delete::refusal(&e)),
            Err(Failure::Transport(e)) => {
                r.retry = Some(body);
                r.note = Some(format!(
                    "{} · {e}",
                    tr("Not confirmed. Press Enter to send the same request again.")
                ));
            }
        }
    }

    /// Follow the snapshot. A conversation that is gone has no name. A choice
    /// that came true, here or in another client, must not leave Enter on the
    /// line above it.
    pub(super) fn check_rename(&mut self) {
        let Some(r) = &self.rename else {
            return;
        };
        let subjects = items(&self.data["subjects"]);
        let done = if !subjects.iter().any(|s| s["id"] == r.subject.as_str()) {
            "Conversation removed from the subject list"
        } else if r.automatic && !self.named_by_hand() {
            "Aeolus names this conversation again."
        } else {
            return;
        };
        self.rename = None;
        if self.overlay == OVERLAY {
            self.overlay.clear();
            self.info = tr(done).into();
        }
    }
}
