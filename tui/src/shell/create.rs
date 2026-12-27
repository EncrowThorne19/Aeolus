//! A new conversation in a known place. `n` in the Subjects panel pins the
//! console draft to `projects/create` with the project of the selected row,
//! `N` with a chosen one. Only this recipient carries a `cwd` or asks for
//! General. It bypasses console routing and never turns into a console send.
use super::{App, Draft, Focus, items};
use crate::i18n::tr;
use serde_json::{Value, json};

pub(crate) const ROUTE: &str = "projects/create";

pub(crate) enum Place<'a> {
    General,
    Directory(&'a str),
}

/// Where a console draft creates a conversation, if pinned.
pub(crate) fn creation_place(draft: &Draft) -> Option<Place<'_>> {
    let (path, body) = draft.recipient.as_ref()?;
    if draft.id != "main" || path != ROUTE {
        None
    } else if body["general"] == true {
        Some(Place::General)
    } else {
        body["cwd"].as_str().map(Place::Directory)
    }
}

impl App {
    /// The daemon lists profiles when it offers explicit creation.
    pub(crate) fn offers_create(&self) -> bool {
        self.data["profiles"].is_array()
    }

    fn offers_projects(&self, part: &str) -> bool {
        items(&self.data["features"]["projects"])
            .iter()
            .any(|v| v == part)
    }

    /// The daemon creates conversations in General.
    pub(crate) fn offers_general(&self) -> bool {
        self.offers_projects("general")
    }

    /// The daemon lists the folders of a directory.
    pub(crate) fn offers_directories(&self) -> bool {
        self.offers_projects("directories")
    }

    /// Where `n` would create a conversation from the selected row, when
    /// offered. Each one in General has a folder of its own, so its directory
    /// never stands for General.
    pub(crate) fn new_here_target(&self) -> Option<Value> {
        if !self.offers_create() || self.focus != Focus::Tree {
            return None;
        }
        let row = self.selected_row()?;
        let subject = items(&self.data["subjects"])
            .iter()
            .find(|s| s["id"] == row);
        if row == super::GENERAL || subject.is_some_and(|s| s["general"] == true) {
            return self.offers_general().then(|| json!({"general": true}));
        }
        let cwd = match subject {
            Some(s) => s["cwd"].as_str(),
            None => super::project_directory(&row),
        };
        cwd.filter(|cwd| cwd.starts_with('/'))
            .map(|cwd| json!({ "cwd": cwd }))
    }

    /// The pinned creation recipient of the open console draft.
    pub(super) fn creation_recipient(&self) -> Option<(String, Value)> {
        creation_place(self.draft())?;
        self.draft().recipient.clone()
    }

    pub(super) fn open_created(&mut self, receipt: &Value) {
        let Some(id) = receipt["subjectId"].as_str() else {
            return;
        };
        let current = if let Some(seq) = receipt["throughSeq"].as_u64() {
            self.snapshot_floor = self.snapshot_floor.max(seq);
            self.data["throughSeq"]
                .as_u64()
                .is_some_and(|seen| seen >= seq)
        } else if let Ok(snapshot) = crate::daemon::call("snapshot", None)
            && snapshot["throughSeq"].is_u64()
        {
            // Older receipts lack a cursor. A read after the write supplies
            // one without repeating the creation request.
            self.update_snapshot(snapshot);
            true
        } else {
            false
        };
        if current && !items(&self.data["subjects"]).iter().any(|s| s["id"] == id) {
            // An idempotent retry can replay a receipt after a real removal.
            self.info = tr("Conversation removed from the subject list").into();
            return;
        }
        self.open(id.to_owned());
    }

    pub(super) fn new_here(&mut self) {
        if self.list.tree_changed {
            self.info = tr("Subject changed. Select the item again.").into();
            self.list.tree_changed = false;
            return;
        }
        if let Some(body) = self.new_here_target() {
            self.address_creation(body);
        }
    }

    /// Whether the console draft can take a new recipient. Text or an answer
    /// to a question has to be sent or cleared first.
    pub(super) fn console_free(&mut self) -> bool {
        // The console is always the first tab.
        let console = &self.tabs[0];
        let other = console.recipient.as_ref().is_some_and(|(p, _)| p != ROUTE);
        let free = console.is_empty() && !other;
        if !free {
            self.info = tr("Console draft is not empty. Send or clear it first.").into();
        }
        free
    }

    /// Open the console draft for the first message of a new conversation.
    pub(super) fn address_creation(&mut self, body: Value) {
        if !self.console_free() {
            return;
        }
        self.dismiss();
        self.tab = 0;
        self.feed_target = None;
        self.tabs[0].address((ROUTE.to_owned(), body));
        self.insert();
    }
}
