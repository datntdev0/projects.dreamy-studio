use crate::features::postproduction::exporter::acceleration::GPU_BACKENDS;
use crate::features::postproduction::exporter::acceleration::backend_label;
use crate::features::postproduction::exporter::acceleration::encoder_name;
use crate::features::postproduction::exporter::models::ExporterBackend;
use crate::features::postproduction::exporter::models::ExporterHardware;
use crate::features::postproduction::exporter::models::ExporterVideoCodec;
use crate::shared::ffmpeg;
use crate::shared::process::hide_window;
use crate::shared::process::output_with_timeout;
use std::path::Path;
use std::path::PathBuf;
use std::process::Command;
use std::process::Stdio;
use std::sync::Mutex;
use std::sync::PoisonError;
use std::thread;
use std::thread::JoinHandle;
use std::time::Duration;

const PROBE_TIMEOUT: Duration = Duration::from_secs(8);
const PROBE_SOURCE: &str = "color=c=black:s=256x144:r=24:d=0.2";
const PROBE_FRAMES: &str = "4";
const GPU_CODECS: [ExporterVideoCodec; 2] = [ExporterVideoCodec::H264, ExporterVideoCodec::H265];
const CPU_CODECS: [ExporterVideoCodec; 4] = [
    ExporterVideoCodec::H264,
    ExporterVideoCodec::H265,
    ExporterVideoCodec::Prores,
    ExporterVideoCodec::Vp9,
];

static CACHE: Mutex<Option<Vec<ExporterHardware>>> = Mutex::new(None);

type Capability = (ExporterBackend, ExporterVideoCodec);

struct Probe {
    capability: Capability,
    result: JoinHandle<bool>,
}

fn probe_args(backend: ExporterBackend, encoder: &str) -> Vec<String> {
    let mut args: Vec<String> = [
        "-v",
        "error",
        "-nostdin",
        "-f",
        "lavfi",
        "-i",
        PROBE_SOURCE,
        "-frames:v",
        PROBE_FRAMES,
        "-c:v",
        encoder,
    ]
    .map(ToString::to_string)
    .to_vec();
    if backend == ExporterBackend::Qsv {
        args.extend(["-pix_fmt", "nv12"].map(ToString::to_string));
    }
    args.extend(["-f", "null", "-"].map(ToString::to_string));
    args
}

fn run_probe(sidecar: PathBuf, args: Vec<String>) -> bool {
    let mut command = Command::new(sidecar);
    command.args(args).stdin(Stdio::null());
    hide_window(&mut command);
    output_with_timeout(&mut command, PROBE_TIMEOUT).is_ok_and(|output| output.status.success())
}

fn start_probe(sidecar: &Path, capability: Capability) -> Option<Probe> {
    let encoder = encoder_name(capability.0, capability.1)?;
    let sidecar = sidecar.to_path_buf();
    let args = probe_args(capability.0, encoder);
    Some(Probe {
        capability,
        result: thread::spawn(move || run_probe(sidecar, args)),
    })
}

fn finish_probe(probe: Probe) -> Option<Capability> {
    probe
        .result
        .join()
        .unwrap_or(false)
        .then_some(probe.capability)
}

fn entry(backend: ExporterBackend, codecs: Vec<ExporterVideoCodec>) -> ExporterHardware {
    ExporterHardware {
        id: backend,
        label: backend_label(backend).to_string(),
        available: !codecs.is_empty(),
        codecs,
    }
}

fn gpu_entry(backend: ExporterBackend, working: &[Capability]) -> ExporterHardware {
    let codecs = GPU_CODECS
        .into_iter()
        .filter(|codec| working.contains(&(backend, *codec)))
        .collect();
    entry(backend, codecs)
}

fn hardware_list(working: &[Capability]) -> Vec<ExporterHardware> {
    let mut list = vec![entry(ExporterBackend::Cpu, CPU_CODECS.to_vec())];
    list.extend(
        GPU_BACKENDS
            .into_iter()
            .map(|backend| gpu_entry(backend, working)),
    );
    list
}

fn probe_all(sidecar: &Path) -> Vec<ExporterHardware> {
    let probes: Vec<Probe> = GPU_BACKENDS
        .into_iter()
        .flat_map(|backend| GPU_CODECS.map(|codec| (backend, codec)))
        .filter_map(|capability| start_probe(sidecar, capability))
        .collect();
    let working: Vec<Capability> = probes.into_iter().filter_map(finish_probe).collect();
    hardware_list(&working)
}

pub fn detect_hardware() -> Vec<ExporterHardware> {
    let mut cache = CACHE.lock().unwrap_or_else(PoisonError::into_inner);
    if let Some(found) = cache.as_ref() {
        return found.clone();
    }
    let Ok(sidecar) = ffmpeg::sidecar_path() else {
        return hardware_list(&[]);
    };
    let found = probe_all(&sidecar);
    *cache = Some(found.clone());
    found
}
