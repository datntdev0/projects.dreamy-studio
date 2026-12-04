#[derive(Debug, Clone, PartialEq, Eq)]
pub struct StreamChunk {
    pub mime: String,
    pub total: u64,
    pub start: u64,
    pub end: u64,
    pub bytes: Vec<u8>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum StreamKind {
    Sound,
    Video,
}

impl StreamKind {
    pub fn max_chunk(self) -> u64 {
        match self {
            Self::Sound => 2 * 1024 * 1024,
            Self::Video => 8 * 1024 * 1024,
        }
    }
}
