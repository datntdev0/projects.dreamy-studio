use super::*;
use std::cell::Cell;

const NOVEL: i64 = 7;

struct FakeNovels {
    chapter_calls: Cell<usize>,
    chapters: Result<Vec<ChapterRow>, String>,
    paragraphs: Vec<(String, Result<Vec<ParagraphRow>, String>)>,
    read_calls: Cell<usize>,
}

impl FakeNovels {
    fn new(chapters: Vec<ChapterRow>) -> Self {
        Self {
            chapter_calls: Cell::new(0),
            chapters: Ok(chapters),
            paragraphs: Vec::new(),
            read_calls: Cell::new(0),
        }
    }

    fn with_paragraphs(mut self, chapter_id: &str, rows: Vec<ParagraphRow>) -> Self {
        self.paragraphs.push((chapter_id.to_string(), Ok(rows)));
        self
    }

    fn with_read_failure(mut self, chapter_id: &str) -> Self {
        self.paragraphs
            .push((chapter_id.to_string(), Err("unreadable".to_string())));
        self
    }
}

impl NovelSource for FakeNovels {
    fn list(&self) -> Result<Vec<crate::features::novel::models::NovelSummary>, String> {
        Ok(Vec::new())
    }

    fn chapters(&self, novel_id: i64) -> Result<Vec<ChapterRow>, String> {
        self.chapter_calls.set(self.chapter_calls.get() + 1);
        if novel_id != NOVEL {
            return Err(format!("novel {novel_id} not found"));
        }
        self.chapters.clone()
    }

    fn chapter_read(&self, _novel_id: i64, chapter_id: &str) -> Result<Vec<ParagraphRow>, String> {
        self.read_calls.set(self.read_calls.get() + 1);
        self.paragraphs
            .iter()
            .find(|(id, _)| id == chapter_id)
            .map(|(_, rows)| rows.clone())
            .unwrap_or_else(|| Err("chapter not found".to_string()))
    }

    fn search(
        &self,
        _novel_id: i64,
        _query: &str,
    ) -> Result<Vec<crate::features::novel::models::ChapterMatch>, String> {
        Ok(Vec::new())
    }
}

fn chapter(id: &str, seq: i64) -> ChapterRow {
    ChapterRow {
        id: id.to_string(),
        novel_id: NOVEL,
        seq,
        title: format!("Chapter {seq}"),
        word_count: 0,
        created_at: String::new(),
        updated_at: String::new(),
    }
}

fn paragraph(n: usize, text: &str) -> ParagraphRow {
    ParagraphRow {
        n,
        text: text.to_string(),
        hashcheck: String::new(),
    }
}

fn cite(chapter: i64, p: i64, quote: &str) -> AssistantCitation {
    AssistantCitation {
        novel_id: NOVEL,
        chapter,
        p,
        quote: quote.to_string(),
    }
}

fn novels() -> FakeNovels {
    FakeNovels::new(vec![chapter("c1", 1), chapter("c2", 2)])
        .with_paragraphs(
            "c1",
            vec![
                paragraph(1, "The rider crossed the river at dawn."),
                paragraph(2, "  Nobody followed her.  "),
            ],
        )
        .with_paragraphs("c2", vec![paragraph(1, "Second chapter opens.")])
}

mod reply_parse {
    use super::*;

    #[test]
    fn returns_plain_text_without_citations() {
        let (text, citations) = parse("  An answer.  \n");

        assert_eq!(text, "An answer.");
        assert!(citations.is_empty());
    }

    #[test]
    fn strips_the_block_and_parses_its_citations() {
        let raw = "Answer.\n<citations>[{\"novelId\":7,\"chapter\":1,\"p\":2,\"quote\":\"q\"}]</citations>\n";

        let (text, citations) = parse(raw);

        assert_eq!(text, "Answer.");
        assert_eq!(citations, vec![cite(1, 2, "q")]);
    }

    #[test]
    fn keeps_the_last_block_and_strips_every_block() {
        let raw = "A <citations>[{\"novelId\":7,\"chapter\":1,\"p\":1,\"quote\":\"old\"}]</citations> \
                   B <citations>[{\"novelId\":7,\"chapter\":2,\"p\":1,\"quote\":\"new\"}]</citations> C";

        let (text, citations) = parse(raw);

        assert_eq!(text, "A  B  C");
        assert_eq!(citations, vec![cite(2, 1, "new")]);
    }

    #[test]
    fn normalizes_windows_line_breaks() {
        let (text, citations) = parse("One\r\nTwo\r\n<citations>\r\n[]\r\n</citations>");

        assert_eq!(text, "One\nTwo");
        assert!(citations.is_empty());
    }

    #[test]
    fn reads_a_json_code_fence() {
        let raw = "Done<citations>\n```json\n[{\"novelId\":7,\"chapter\":1,\"p\":1,\"quote\":\"q\"}]\n```\n</citations>";

        let (_, citations) = parse(raw);

        assert_eq!(citations, vec![cite(1, 1, "q")]);
    }

    #[test]
    fn reads_a_bare_code_fence() {
        let raw = "Done<citations>```[{\"novelId\":7,\"chapter\":1,\"p\":1,\"quote\":\"q\"}]```</citations>";

        let (_, citations) = parse(raw);

        assert_eq!(citations.len(), 1);
    }

    #[test]
    fn ignores_a_block_with_invalid_json() {
        let (text, citations) = parse("Answer <citations>not json</citations>");

        assert_eq!(text, "Answer");
        assert!(citations.is_empty());
    }

    #[test]
    fn ignores_a_block_that_is_not_an_array() {
        let (_, citations) = parse("A <citations>{\"quote\":\"q\"}</citations>");

        assert!(citations.is_empty());
    }

    #[test]
    fn skips_the_items_that_are_not_citations() {
        let raw = "A <citations>[1,{\"quote\":\"missing fields\"},\
                   {\"novelId\":7,\"chapter\":1,\"p\":1,\"quote\":\"ok\"}]</citations>";

        let (_, citations) = parse(raw);

        assert_eq!(citations, vec![cite(1, 1, "ok")]);
    }

    #[test]
    fn leaves_an_unclosed_tag_in_the_text() {
        let (text, citations) = parse("Answer <citations>[{\"quote\":\"q\"}]");

        assert_eq!(text, "Answer <citations>[{\"quote\":\"q\"}]");
        assert!(citations.is_empty());
    }

    #[test]
    fn keeps_the_text_around_an_earlier_closed_block() {
        let raw = "A <citations>[]</citations> B <citations>tail";

        let (text, _) = parse(raw);

        assert_eq!(text, "A  B <citations>tail");
    }
}

mod reply_verify {
    use super::*;

    #[test]
    fn keeps_a_quote_found_in_the_paragraph() {
        let kept = verify(vec![cite(1, 1, "crossed the river")], &novels());

        assert_eq!(kept, vec![cite(1, 1, "crossed the river")]);
    }

    #[test]
    fn keeps_a_quote_that_only_matches_once_trimmed() {
        let kept = verify(vec![cite(1, 2, "  Nobody followed her.  ")], &novels());

        assert_eq!(kept.len(), 1);
    }

    #[test]
    fn keeps_a_padded_quote_when_the_trimmed_text_matches() {
        let kept = verify(vec![cite(1, 1, "  crossed the river  ")], &novels());

        assert_eq!(kept.len(), 1);
    }

    #[test]
    fn drops_an_empty_or_blank_quote() {
        let kept = verify(vec![cite(1, 1, ""), cite(1, 1, "   ")], &novels());

        assert!(kept.is_empty());
    }

    #[test]
    fn drops_a_paragraph_number_below_one() {
        let kept = verify(vec![cite(1, 0, "rider"), cite(1, -2, "rider")], &novels());

        assert!(kept.is_empty());
    }

    #[test]
    fn drops_a_quote_that_the_paragraph_does_not_contain() {
        let kept = verify(vec![cite(1, 1, "crossed the sea")], &novels());

        assert!(kept.is_empty());
    }

    #[test]
    fn drops_a_quote_taken_from_another_paragraph() {
        let kept = verify(vec![cite(1, 1, "Nobody followed")], &novels());

        assert!(kept.is_empty());
    }

    #[test]
    fn drops_a_paragraph_that_does_not_exist() {
        let kept = verify(vec![cite(1, 9, "rider")], &novels());

        assert!(kept.is_empty());
    }

    #[test]
    fn drops_a_chapter_the_novel_does_not_have() {
        let kept = verify(vec![cite(5, 1, "rider")], &novels());

        assert!(kept.is_empty());
    }

    #[test]
    fn drops_a_novel_the_source_cannot_list() {
        let unknown = AssistantCitation {
            novel_id: 99,
            ..cite(1, 1, "rider")
        };

        let kept = verify(vec![unknown], &novels());

        assert!(kept.is_empty());
    }

    #[test]
    fn drops_a_chapter_that_cannot_be_read() {
        let source = FakeNovels::new(vec![chapter("c1", 1)]).with_read_failure("c1");

        let kept = verify(vec![cite(1, 1, "rider")], &source);

        assert!(kept.is_empty());
    }

    #[test]
    fn drops_every_citation_when_chapters_fail_to_load() {
        let source = FakeNovels {
            chapters: Err("offline".to_string()),
            ..FakeNovels::new(Vec::new())
        };

        let kept = verify(vec![cite(1, 1, "rider")], &source);

        assert!(kept.is_empty());
    }

    #[test]
    fn keeps_the_valid_citations_in_their_order() {
        let kept = verify(
            vec![
                cite(2, 1, "Second chapter"),
                cite(1, 1, "not there"),
                cite(1, 1, "dawn"),
            ],
            &novels(),
        );

        assert_eq!(kept, vec![cite(2, 1, "Second chapter"), cite(1, 1, "dawn")]);
    }

    #[test]
    fn loads_each_novel_and_chapter_only_once() {
        let source = novels();

        verify(
            vec![
                cite(1, 1, "rider"),
                cite(1, 2, "followed"),
                cite(1, 1, "dawn"),
            ],
            &source,
        );

        assert_eq!(source.chapter_calls.get(), 1);
        assert_eq!(source.read_calls.get(), 1);
    }

    #[test]
    fn remembers_a_chapter_that_failed_to_read() {
        let source = FakeNovels::new(vec![chapter("c1", 1)]).with_read_failure("c1");

        verify(vec![cite(1, 1, "a"), cite(1, 2, "b")], &source);

        assert_eq!(source.read_calls.get(), 1);
    }
}
