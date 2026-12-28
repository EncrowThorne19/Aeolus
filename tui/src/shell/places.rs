//! Choose where a new conversation works. `N` in the Subjects panel offers
//! General and the known projects, and completes a typed path with the
//! folders of the daemon. The choice only addresses the console draft.
use super::{App, Focus, delete::Call, field::Field};
use crate::{daemon::Failure, i18n::tr};
use ratatui::crossterm::event::{KeyCode, KeyEvent, KeyEventKind};
use serde_json::{Value, json};

/// The overlay name, also its translated title.
pub(crate) const OVERLAY: &str = "New conversation";

pub(crate) struct Choice {
    pub name: String,
    /// None is General.
    pub path: Option<String>,
}

/// The folders of one directory.
struct Listing {
    /// As typed, without the name that is still incomplete.
    directory: String,
    number: u64,
    answer: Option<Result<Value, String>>,
}

/// Reads of directories. They outlive the dialog that asked for them.
#[derive(Default)]
pub(crate) struct Listings {
    next: Option<Call>,
    count: u64,
}

impl Listings {
    /// Only the newest answer counts, so a read that has not started can go.
    fn read(&mut self, directory: &str) -> u64 {
        self.count += 1;
        self.next = Some((self.count, route(directory), None));
        self.count
    }
}

pub(crate) struct Places {
    pub input: Field,
    /// A row of the list. None while a typed path stands for itself.
    pub selected: Option<usize>,
    /// Why nothing was chosen.
    pub note: Option<String>,
    listing: Option<Listing>,
    /// The daemon looks at the typed path that Enter chose.
    check: Option<u64>,
}

/// A typed path. Any other text searches the known projects.
fn is_path(text: &str) -> bool {
    text.starts_with(['/', '~'])
}

/// The directory in front of the last name, and that name.
fn split(path: &str) -> (&str, &str) {
    path.split_at(path.rfind('/').map_or(path.len(), |at| at + 1))
}

/// Without the slashes at the end. The root keeps its own.
fn trimmed(path: &str) -> &str {
    let short = path.trim_end_matches('/');
    if short.is_empty() { "/" } else { short }
}

fn join(directory: &str, name: &str) -> String {
    format!("{}/{name}", directory.trim_end_matches('/'))
}

fn route(directory: &str) -> String {
    let mut route = String::from("directories?path=");
    for byte in trimmed(directory).bytes() {
        if byte.is_ascii_alphanumeric() || b"/-._~".contains(&byte) {
            route.push(byte.into());
        } else {
            route.push_str(&format!("%{byte:02X}"));
        }
    }
    route
}

/// The daemon's words, or why there are none.
fn reason(failure: Failure) -> String {
    match failure {
        Failure::Rejected(e) => super::delete::refusal(&e),
        Failure::Transport(e) => format!("{} · {e}", tr("Could not read the folders.")),
    }
}

impl Places {
    pub(crate) fn typed_path(&self) -> bool {
        is_path(self.input.text())
    }
    /// The answer for the directory in front of the typed name.
    fn answer(&self) -> Option<&Result<Value, String>> {
        self.listing.as_ref()?.answer.as_ref()
    }
    /// What the daemon said about the typed directory.
    pub(crate) fn refused(&self) -> Option<&str> {
        self.answer()?.as_ref().err().map(String::as_str)
    }
    pub(crate) fn truncated(&self) -> bool {
        matches!(self.answer(), Some(Ok(v)) if v["truncated"] == true)
    }
    pub(crate) fn loading(&self) -> bool {
        self.check.is_some() || self.listing.as_ref().is_some_and(|l| l.answer.is_none())
    }
}

impl App {
    /// `N` in Subjects.
    pub(super) fn open_places(&mut self) {
        if !self.offers_create() || self.focus != Focus::Tree {
            return;
        }
        if !self.console_free() {
            return;
        }
        self.info.clear();
        self.places = Some(Places {
            input: Field::new(""),
            selected: Some(0),
            note: None,
            listing: None,
            check: None,
        });
        self.overlay = OVERLAY.into();
    }

    fn close_places(&mut self) {
        self.places = None;
        self.overlay.clear();
    }

    /// The rows of the list for the text in the line.
    pub(crate) fn place_choices(&self) -> Vec<Choice> {
        let Some(p) = &self.places else {
            return vec![];
        };
        let text = p.input.text();
        if is_path(text) {
            let Some(Ok(answer)) = p.answer() else {
                return vec![];
            };
            let directory = answer["path"].as_str().unwrap_or_default();
            let prefix = split(text).1;
            return super::items(&answer["folders"])
                .iter()
                .filter_map(Value::as_str)
                .filter(|name| name.starts_with(prefix))
                .map(|name| Choice {
                    name: name.to_owned(),
                    path: Some(join(directory, name)),
                })
                .collect();
        }
        let general = self.offers_general().then(|| Choice {
            name: tr("General").to_owned(),
            path: None,
        });
        let known = self.projects().into_iter().filter_map(|project| {
            let heading = project.heading?;
            Some(Choice {
                path: Some(heading.directory()?.to_owned()),
                name: heading.name,
            })
        });
        let search = text.trim().to_lowercase();
        let found = |text: &str| text.to_lowercase().contains(&search);
        general
            .into_iter()
            .chain(known)
            .filter(|c| found(&c.name) || c.path.as_deref().is_some_and(found))
            .collect()
    }

    pub(super) fn places_key(&mut self, k: KeyEvent) {
        if self.places.is_none() {
            return self.overlay.clear();
        }
        match k.code {
            KeyCode::Esc => self.close_places(),
            KeyCode::Up | KeyCode::Down => self.move_place(k.code == KeyCode::Down),
            KeyCode::Tab => self.complete_place(),
            KeyCode::Enter if k.kind == KeyEventKind::Press => self.choose_place(),
            _ => self.edit_place(|input| input.key(k)),
        }
    }

    /// Change the line and follow it with the list below.
    pub(super) fn edit_place(&mut self, action: impl FnOnce(&mut Field)) {
        let lists = self.offers_directories();
        let Some(p) = self.places.as_mut() else {
            return;
        };
        let before = p.input.text().to_owned();
        action(&mut p.input);
        let text = p.input.text();
        if text == before {
            return;
        }
        p.note = None;
        p.check = None;
        p.selected = (!is_path(text)).then_some(0);
        if !is_path(text) || !lists {
            p.listing = None;
            return;
        }
        let directory = split(text).0.to_owned();
        if p.listing.as_ref().is_none_or(|l| l.directory != directory) {
            p.listing = Some(Listing {
                number: self.listings.read(&directory),
                directory,
                answer: None,
            });
        }
    }

    fn move_place(&mut self, down: bool) {
        let last = self.place_choices().len().checked_sub(1);
        if let (Some(p), Some(last)) = (self.places.as_mut(), last) {
            p.selected = Some(match p.selected {
                None if down => 0,
                None => last,
                Some(at) if down => (at + 1).min(last),
                Some(at) => at.saturating_sub(1).min(last),
            });
        }
    }

    /// Continue the line with the selected row, or with what all matching
    /// folders have in common.
    fn complete_place(&mut self) {
        let choices = self.place_choices();
        let Some(p) = &self.places else {
            return;
        };
        let text = p.input.text();
        let chosen = p.selected.and_then(|at| choices.get(at));
        let next = if !is_path(text) {
            let Some(path) = chosen.and_then(|c| c.path.as_deref()) else {
                return;
            };
            join(path, "")
        } else {
            let directory = split(text).0;
            if let Some(name) = chosen
                .or(choices.first().filter(|_| choices.len() == 1))
                .map(|c| c.name.as_str())
            {
                join(&join(directory, name), "")
            } else {
                let mut names = choices.iter().map(|c| c.name.as_str());
                let mut common = names.next().unwrap_or_default();
                for name in names {
                    let same = common
                        .char_indices()
                        .zip(name.chars())
                        .find(|((_, a), b)| a != b)
                        .map_or(common.len().min(name.len()), |((at, _), _)| at);
                    common = &common[..same];
                }
                if common.is_empty() {
                    return;
                }
                join(directory, common)
            }
        };
        self.edit_place(|input| *input = Field::new(&next));
    }

    fn choose_place(&mut self) {
        let mut choices = self.place_choices();
        let lists = self.offers_directories();
        let Some(p) = self.places.as_mut() else {
            return;
        };
        let text = p.input.text().trim_end().to_owned();
        if let Some(at) = p.selected.filter(|at| *at < choices.len()) {
            let target = match choices.swap_remove(at).path {
                Some(path) => json!({ "cwd": path }),
                None => json!({ "general": true }),
            };
            self.create_in(target);
        } else if !is_path(&text) {
            p.note = Some(tr("No project has this name. Type a path with / or ~.").into());
        } else if !lists {
            self.create_in(json!({ "cwd": trimmed(&text) }));
        } else if p.check.is_none() {
            p.check = Some(self.listings.read(&text));
            p.note = None;
        }
    }

    fn create_in(&mut self, body: Value) {
        self.close_places();
        self.address_creation(body);
    }

    /// The next read of a directory for the caller to run in the background.
    pub fn take_listing(&mut self) -> Option<Call> {
        self.listings.next.take()
    }

    pub fn receive_listing(&mut self, number: u64, result: Result<Value, Failure>) {
        let Some(p) = self.places.as_mut() else {
            return;
        };
        if p.check == Some(number) {
            p.check = None;
            match result.map_err(reason) {
                Ok(answer) if answer["path"].is_string() => {
                    self.create_in(json!({ "cwd": answer["path"] }));
                }
                Ok(_) => p.note = Some(tr("Could not read the folders.").into()),
                Err(e) => p.note = Some(e),
            }
        } else if let Some(l) = p.listing.as_mut().filter(|l| l.number == number) {
            l.answer = Some(result.map_err(reason));
        }
    }
}
