use crate::features::browser::files;
use crate::features::browser::files::NODE_ITEM;
use crate::features::browser::models::BrowserError;
use crate::features::browser::models::BrowserErrorCode;
use crate::features::browser::models::BrowserSessionStatus;
use crate::features::browser::models::BrowserSessionView;
use crate::features::browser::models::PROFILES;
use crate::features::browser::models::SessionCheck;
use crate::features::browser::models::SessionProfile;
use crate::features::browser::worker::BrowserWorker;
use crate::features::browser::worker::WorkerHandle;
use crate::features::browser::worker::WorkerLaunch;
use crate::features::browser::worker::ignore_progress;
use crate::features::browser::worker::lock;
use crate::features::settings::browser::BrowserSessionSettings;
use crate::features::settings::install::CliInstaller;
use crate::features::settings::install::InstallProgress;
use crate::features::settings::install::InstallState;
use crate::features::settings::repository::SettingsRepository;
use crate::infra::logging::Logger;
use crate::infra::startup::manifest::executable_of;
use crate::shared::config::AppConfig;
use chrono::Utc;
use serde_json::Value;
use serde_json::json;
use std::path::PathBuf;
use std::sync::Arc;
use std::sync::Mutex;
use std::sync::MutexGuard;
use std::sync::TryLockError;
use std::sync::Weak;
use std::sync::atomic::AtomicBool;
use std::sync::atomic::Ordering;
use std::thread;
use std::time::Duration;
use std::time::Instant;

const LOG_TARGET: &str = "browser";
const IDLE_TIMEOUT: Duration = Duration::from_secs(10 * 60);
const IDLE_POLL: Duration = Duration::from_secs(30);
const OPEN_OP: &str = "session.open";
const CHECK_OP: &str = "session.check";
const HINT_MASK: &str = "•••";

pub struct BrowserDeps {
    pub config: AppConfig,
    pub settings: SettingsRepository,
    pub installer: CliInstaller,
    pub logger: Logger,
}

pub struct BrowserSessionService {
    config: AppConfig,
    settings: SettingsRepository,
    installer: CliInstaller,
    logger: Logger,
    slots: Vec<SessionSlot>,
    settings_gate: Mutex<()>,
    closed: AtomicBool,
}

struct SessionSlot {
    profile: &'static SessionProfile,
    worker: Mutex<Option<LiveWorker>>,
    activity: Mutex<SlotActivity>,
}

struct LiveWorker {
    worker: BrowserWorker,
    used_at: Instant,
}

#[derive(Default)]
struct SlotActivity {
    handle: Option<WorkerHandle>,
    checking: bool,
    error: String,
}

impl BrowserSessionService {
    pub fn start(deps: BrowserDeps) -> Arc<Self> {
        let service = Arc::new(Self::new(deps));
        let watcher = Arc::downgrade(&service);
        let spawned = thread::Builder::new()
            .name("browser-idle".to_string())
            .spawn(move || watch_idle(watcher));
        if let Err(error) = spawned {
            let message = format!("idle watcher did not start: {error}");
            service.logger.error(LOG_TARGET, &message);
        }
        service
    }

    fn new(deps: BrowserDeps) -> Self {
        Self {
            config: deps.config,
            settings: deps.settings,
            installer: deps.installer,
            logger: deps.logger,
            slots: PROFILES.iter().map(SessionSlot::new).collect(),
            settings_gate: Mutex::new(()),
            closed: AtomicBool::new(false),
        }
    }

    pub fn list(&self) -> Result<Vec<BrowserSessionView>, BrowserError> {
        self.slots.iter().map(|slot| self.slot_view(slot)).collect()
    }

    pub fn view(&self, id: &str) -> Result<BrowserSessionView, BrowserError> {
        self.slot_view(self.slot(id)?)
    }

    pub fn install(
        &self,
        id: &str,
        progress: &dyn Fn(InstallProgress),
    ) -> Result<BrowserSessionView, BrowserError> {
        self.slot(id)?;
        self.installer
            .install(NODE_ITEM, progress)
            .map_err(BrowserError::internal)?;
        self.view(id)
    }

    pub fn install_cancel(&self, id: &str) -> Result<(), BrowserError> {
        self.slot(id)?;
        self.installer.cancel(NODE_ITEM);
        Ok(())
    }

    pub fn connect(&self, id: &str) -> Result<BrowserSessionView, BrowserError> {
        self.open_window(id)?;
        self.view(id)
    }

    pub fn open_window(&self, id: &str) -> Result<(), BrowserError> {
        let slot = self.slot(id)?;
        let idle = AtomicBool::new(false);
        self.operate(slot, OPEN_OP, json!({ "foreground": true }), &idle)?;
        slot.activity().error.clear();
        Ok(())
    }

    pub fn check(&self, id: &str) -> Result<BrowserSessionView, BrowserError> {
        let slot = self.slot(id)?;
        slot.begin_check();
        let idle = AtomicBool::new(false);
        let outcome = self
            .operate(slot, CHECK_OP, json!({}), &idle)
            .and_then(parse_check)
            .and_then(|check| self.record_check(id, &check));
        slot.finish_check(outcome.err());
        self.view(id)
    }

    pub fn disconnect(&self, id: &str) -> Result<BrowserSessionView, BrowserError> {
        let slot = self.slot(id)?;
        {
            let mut guard = lock(&slot.worker);
            slot.release(&mut guard);
            files::remove_profile(&files::profile_dir(&self.config, id))?;
        }
        self.update_session(id, |session| *session = session.reset())?;
        slot.activity().error.clear();
        self.logger.info(LOG_TARGET, &format!("{id} disconnected"));
        self.view(id)
    }

    pub fn set_show_window(
        &self,
        id: &str,
        show: bool,
    ) -> Result<BrowserSessionView, BrowserError> {
        self.slot(id)?;
        self.update_session(id, |session| session.show_window = show)?;
        self.view(id)
    }

    pub(super) fn perform(
        &self,
        id: &str,
        op: &str,
        args: Value,
        progress: &dyn Fn(&str, f64),
        cancel: &AtomicBool,
    ) -> Result<Value, BrowserError> {
        self.run(self.slot(id)?, op, args, progress, cancel)
    }

    pub fn shutdown(&self) {
        self.closed.store(true, Ordering::SeqCst);
        for slot in &self.slots {
            match slot.worker.try_lock() {
                Ok(mut guard) => slot.release(&mut guard),
                Err(TryLockError::Poisoned(poisoned)) => slot.release(&mut poisoned.into_inner()),
                Err(TryLockError::WouldBlock) => slot.kill(),
            }
        }
    }

    fn reap_idle(&self) {
        for slot in &self.slots {
            let mut guard = match slot.worker.try_lock() {
                Ok(guard) => guard,
                Err(TryLockError::Poisoned(poisoned)) => poisoned.into_inner(),
                Err(TryLockError::WouldBlock) => continue,
            };
            let idle = guard
                .as_ref()
                .is_some_and(|live| live.used_at.elapsed() >= IDLE_TIMEOUT);
            if idle {
                slot.release(&mut guard);
                let message = format!("{} worker stopped after idle timeout", slot.profile.id);
                self.logger.info(LOG_TARGET, &message);
            }
        }
    }

    fn operate(
        &self,
        slot: &SessionSlot,
        op: &str,
        args: Value,
        cancel: &AtomicBool,
    ) -> Result<Value, BrowserError> {
        self.run(slot, op, args, &ignore_progress, cancel)
    }

    fn run(
        &self,
        slot: &SessionSlot,
        op: &str,
        args: Value,
        progress: &dyn Fn(&str, f64),
        cancel: &AtomicBool,
    ) -> Result<Value, BrowserError> {
        let mut guard = lock(&slot.worker);
        let live = self.ready_worker(slot, &mut guard)?;
        let outcome = live.worker.request(op, args, progress, cancel);
        live.used_at = Instant::now();
        if let Err(error) = &outcome
            && error.code == BrowserErrorCode::SessionExpired
        {
            let _ = self.record_signed_out(slot.profile.id);
        }
        outcome
    }

    fn ready_worker<'a>(
        &self,
        slot: &SessionSlot,
        guard: &'a mut Option<LiveWorker>,
    ) -> Result<&'a mut LiveWorker, BrowserError> {
        if self.closed.load(Ordering::SeqCst) {
            return Err(BrowserError::worker_failed("The application is closing."));
        }
        let show = self.session_settings(slot.profile.id)?.show_window;
        let reusable = guard
            .as_ref()
            .is_some_and(|live| live.worker.is_alive() && live.worker.show() == show);
        if !reusable {
            slot.release(guard);
            let worker = self.spawn_worker(slot.profile, show)?;
            slot.activity().handle = Some(worker.handle());
            return Ok(guard.insert(LiveWorker {
                worker,
                used_at: Instant::now(),
            }));
        }
        guard
            .as_mut()
            .ok_or_else(|| BrowserError::worker_failed("The browser worker is not running."))
    }

    fn spawn_worker(
        &self,
        profile: &SessionProfile,
        show: bool,
    ) -> Result<BrowserWorker, BrowserError> {
        let launch = WorkerLaunch {
            node: self.node_executable()?,
            script: files::worker_script(&self.config)?,
            profile: files::profile_dir(&self.config, profile.id),
            show,
        };
        let worker = BrowserWorker::spawn(&launch, &self.logger)?;
        let message = format!("{} worker started (show window: {show})", profile.id);
        self.logger.info(LOG_TARGET, &message);
        Ok(worker)
    }

    fn node_executable(&self) -> Result<PathBuf, BrowserError> {
        let installed = self.installer.view(NODE_ITEM).state == InstallState::Installed;
        executable_of(&self.config, NODE_ITEM)
            .filter(|_| installed)
            .ok_or_else(|| {
                BrowserError::new(
                    BrowserErrorCode::RuntimeMissing,
                    "Install the browser runtime in Settings first.",
                )
            })
    }

    fn record_check(&self, id: &str, check: &SessionCheck) -> Result<(), BrowserError> {
        let hint = account_hint(check);
        self.update_session(id, |session| {
            session.signed_in = check.signed_in;
            session.account_hint = if check.signed_in { hint } else { String::new() };
            session.models = check.models.clone();
            session.checked_at = Some(Utc::now().timestamp_millis());
        })
    }

    fn record_signed_out(&self, id: &str) -> Result<(), BrowserError> {
        self.update_session(id, |session| {
            session.signed_in = false;
            session.account_hint.clear();
            session.checked_at = Some(Utc::now().timestamp_millis());
        })
    }

    fn session_settings(&self, id: &str) -> Result<BrowserSessionSettings, BrowserError> {
        let settings = self.settings.load().map_err(BrowserError::internal)?;
        Ok(settings.browser.session(id))
    }

    fn update_session(
        &self,
        id: &str,
        change: impl FnOnce(&mut BrowserSessionSettings),
    ) -> Result<(), BrowserError> {
        let _gate = lock(&self.settings_gate);
        let mut settings = self.settings.load().map_err(BrowserError::internal)?;
        let mut session = settings.browser.session(id);
        change(&mut session);
        if session.is_default() {
            settings.browser.sessions.remove(id);
        } else {
            settings.browser.sessions.insert(id.to_string(), session);
        }
        self.settings
            .save(&settings)
            .map_err(BrowserError::internal)
    }

    fn slot_view(&self, slot: &SessionSlot) -> Result<BrowserSessionView, BrowserError> {
        let session = self.session_settings(slot.profile.id)?;
        let activity = slot.activity();
        Ok(BrowserSessionView {
            id: slot.profile.id.to_string(),
            name: slot.profile.name.to_string(),
            site: slot.profile.site.to_string(),
            services: slot
                .profile
                .services
                .iter()
                .map(|s| s.to_string())
                .collect(),
            runtime: self.installer.view(NODE_ITEM),
            running: activity.handle.as_ref().is_some_and(WorkerHandle::is_alive),
            status: session_status(&activity, &session),
            account_hint: session.account_hint,
            models: session.models,
            checked_at: session.checked_at,
            error: activity.error.clone(),
            show_window: session.show_window,
        })
    }

    fn slot(&self, id: &str) -> Result<&SessionSlot, BrowserError> {
        self.slots
            .iter()
            .find(|slot| slot.profile.id == id)
            .ok_or_else(|| {
                BrowserError::new(
                    BrowserErrorCode::InvalidRequest,
                    format!("Unknown browser session '{id}'."),
                )
            })
    }
}

impl SessionSlot {
    fn new(profile: &'static SessionProfile) -> Self {
        Self {
            profile,
            worker: Mutex::new(None),
            activity: Mutex::new(SlotActivity::default()),
        }
    }

    fn activity(&self) -> MutexGuard<'_, SlotActivity> {
        lock(&self.activity)
    }

    fn begin_check(&self) {
        let mut activity = self.activity();
        activity.checking = true;
        activity.error.clear();
    }

    fn finish_check(&self, failure: Option<BrowserError>) {
        let mut activity = self.activity();
        activity.checking = false;
        activity.error = failure
            .filter(|error| error.code != BrowserErrorCode::SessionExpired)
            .map(|error| error.message)
            .unwrap_or_default();
    }

    fn release(&self, guard: &mut Option<LiveWorker>) {
        if let Some(live) = guard.take() {
            live.worker.close();
        }
        self.activity().handle = None;
    }

    fn kill(&self) {
        if let Some(handle) = self.activity().handle.take() {
            handle.kill();
        }
    }
}

fn watch_idle(service: Weak<BrowserSessionService>) {
    loop {
        thread::sleep(IDLE_POLL);
        let Some(service) = service.upgrade() else {
            return;
        };
        service.reap_idle();
    }
}

fn parse_check(value: Value) -> Result<SessionCheck, BrowserError> {
    serde_json::from_value(value).map_err(|error| {
        BrowserError::new(
            BrowserErrorCode::ProviderChanged,
            format!("Unexpected session check result: {error}"),
        )
    })
}

fn session_status(
    activity: &SlotActivity,
    session: &BrowserSessionSettings,
) -> BrowserSessionStatus {
    if activity.checking {
        BrowserSessionStatus::Checking
    } else if !activity.error.is_empty() {
        BrowserSessionStatus::Error
    } else if session.checked_at.is_none() {
        BrowserSessionStatus::None
    } else if session.signed_in {
        BrowserSessionStatus::SignedIn
    } else {
        BrowserSessionStatus::SignedOut
    }
}

fn account_hint(check: &SessionCheck) -> String {
    match (check.email.as_deref(), check.name.as_deref()) {
        (Some(email), _) if !email.trim().is_empty() => mask_email(email.trim()),
        (_, Some(name)) => mask_word(name.trim()),
        _ => String::new(),
    }
}

fn mask_email(email: &str) -> String {
    match email.split_once('@') {
        Some((local, domain)) => format!("{}@{domain}", mask_word(local)),
        None => mask_word(email),
    }
}

fn mask_word(word: &str) -> String {
    match word.chars().next() {
        Some(first) => format!("{first}{HINT_MASK}"),
        None => String::new(),
    }
}
