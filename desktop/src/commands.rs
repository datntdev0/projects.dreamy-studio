use tauri::Runtime;
use tauri::ipc::Invoke;

type InvokeHandler<R> = Box<dyn Fn(Invoke<R>) -> bool + Send + Sync + 'static>;

pub struct CommandSet<R: Runtime> {
    names: &'static [&'static str],
    handler: InvokeHandler<R>,
}

impl<R: Runtime> CommandSet<R> {
    pub fn new(
        names: &'static [&'static str],
        handler: impl Fn(Invoke<R>) -> bool + Send + Sync + 'static,
    ) -> Self {
        Self {
            names,
            handler: Box::new(handler),
        }
    }

    fn handles(&self, command: &str) -> bool {
        self.names.contains(&command)
    }
}

pub fn router<R: Runtime>(
    sets: Vec<CommandSet<R>>,
) -> impl Fn(Invoke<R>) -> bool + Send + Sync + 'static {
    move |invoke| dispatch(&sets, invoke)
}

fn dispatch<R: Runtime>(sets: &[CommandSet<R>], invoke: Invoke<R>) -> bool {
    let command = invoke.message.command();
    match sets.iter().find(|set| set.handles(command)) {
        Some(set) => (set.handler)(invoke),
        None => false,
    }
}

macro_rules! command_set {
    ($($command:ident),* $(,)?) => {
        pub fn commands<R: tauri::Runtime>() -> $crate::commands::CommandSet<R> {
            $crate::commands::CommandSet::new(
                &[$(stringify!($command)),*],
                tauri::generate_handler![$($command),*],
            )
        }
    };
}

pub mod _blocking;
pub mod _changed;
pub mod app;
pub mod assistant;
pub mod backend;
pub mod browser;
pub mod library;
pub mod novel;
pub mod novel_knowledge;
pub mod novel_translation;
pub mod pipeline;
pub mod postproduction_encoder;
pub mod preproduction_lookbook;
pub mod preproduction_scripting;
pub mod production_audiobook;
pub mod production_canvas;
pub mod production_storybook;
pub mod project;
pub mod settings;
pub mod setup;
pub mod storyboard;
pub mod workflow;
pub mod workspace;
