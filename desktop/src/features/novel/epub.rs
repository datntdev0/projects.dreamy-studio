use roxmltree::Document;
use roxmltree::Node;
use roxmltree::ParsingOptions;
use std::collections::HashMap;

pub const CONTAINER_ENTRY: &str = "META-INF/container.xml";
pub const MIMETYPE: &str = "application/epub+zip";
pub const MIMETYPE_ENTRY: &str = "mimetype";
pub const NAV_ENTRY: &str = "nav.xhtml";
pub const PACKAGE_ENTRY: &str = "content.opf";

const CUSTOM_PREFIX: &str = "dreamy:";
const CUSTOM_VOCABULARY: &str = "urn:dreamy-studio:epub:";
const NAV_ID: &str = "nav";
const COVER_ID: &str = "cover-image";
const XHTML_MEDIA_TYPE: &str = "application/xhtml+xml";
const NAV_MEDIA_TYPE: &str = "application/x-dtbncx+xml";
const XHTML_MEDIA_TYPES: [&str; 2] = ["application/xhtml+xml", "text/html"];
const SKIPPED_ELEMENTS: [&str; 7] = ["head", "script", "style", "nav", "rt", "rp", "svg"];
const HEADINGS: [&str; 6] = ["h1", "h2", "h3", "h4", "h5", "h6"];
const BLOCK_ELEMENTS: [&str; 24] = [
    "address",
    "article",
    "aside",
    "blockquote",
    "dd",
    "div",
    "dl",
    "dt",
    "figcaption",
    "figure",
    "footer",
    "header",
    "hr",
    "li",
    "main",
    "ol",
    "p",
    "pre",
    "section",
    "table",
    "td",
    "th",
    "tr",
    "ul",
];

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct EpubChapter {
    pub file: String,
    pub title: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct EpubBook {
    pub title: String,
    pub name: String,
    pub author: String,
    pub lang: String,
    pub description: String,
    pub tags: Vec<String>,
    pub cover: Option<String>,
    pub chapters: Vec<EpubChapter>,
}

pub struct BookCover<'a> {
    pub href: &'a str,
    pub mime: &'a str,
}

pub struct BookExport<'a> {
    pub identifier: &'a str,
    pub modified: &'a str,
    pub title: &'a str,
    pub name: &'a str,
    pub author: &'a str,
    pub lang: &'a str,
    pub description: &'a str,
    pub tags: &'a [String],
    pub cover: Option<BookCover<'a>>,
    pub chapters: &'a [EpubChapter],
}

struct Item {
    href: String,
    media_type: String,
    properties: String,
}

struct Metadata {
    titles: Vec<String>,
    creators: Vec<String>,
    languages: Vec<String>,
    descriptions: Vec<String>,
    subjects: Vec<String>,
    custom: HashMap<String, String>,
    cover_id: Option<String>,
}

pub type EntryReader<'a> = dyn FnMut(&str) -> Result<Vec<u8>, String> + 'a;

pub fn read_book(read: &mut EntryReader) -> Result<EpubBook, String> {
    let container = read_text(read, CONTAINER_ENTRY)?;
    let opf_path = rootfile_path(&container)?;
    let opf_text = read_text(read, &opf_path)?;
    let opf = parse(&opf_text, &opf_path)?;
    let base = directory_of(&opf_path);

    let metadata = read_metadata(&opf);
    let items = read_items(&opf, &base);
    let spine = read_spine(&opf, &items);
    if spine.is_empty() {
        return Err("the EPUB spine lists no readable chapters".to_string());
    }
    let titles = read_titles(read, &opf, &items);
    let chapters = name_chapters(read, spine, &titles);
    let cover = find_cover(&metadata, &items);
    Ok(build_book(metadata, chapters, cover))
}

pub fn chapter_text(xhtml: &str) -> Result<String, String> {
    let source = xml_source(xhtml);
    let document = parse(&source, "chapter")?;
    let mut collector = TextCollector::default();
    for node in document.descendants().filter(|n| is_element(n, "body")) {
        collector.walk(node);
    }
    collector.flush();
    Ok(collector.lines.join("\n"))
}

pub fn chapter_document(lang: &str, title: &str, paragraphs: &[&str]) -> String {
    let body: String = paragraphs
        .iter()
        .map(|text| format!("    <p>{}</p>\n", escape(text)))
        .collect();
    format!(
        "{}  <body>\n    <h1>{}</h1>\n{body}  </body>\n</html>\n",
        xhtml_head(lang, title),
        escape(title)
    )
}

pub fn container_document() -> String {
    format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n\
         <container version=\"1.0\" xmlns=\"urn:oasis:names:tc:opendocument:xmlns:container\">\n\
         \x20 <rootfiles>\n\
         \x20   <rootfile full-path=\"{PACKAGE_ENTRY}\" media-type=\"application/oebps-package+xml\"/>\n\
         \x20 </rootfiles>\n\
         </container>\n"
    )
}

pub fn nav_document(book: &BookExport) -> String {
    let links: String = book.chapters.iter().map(nav_link).collect();
    format!(
        "{}  <body>\n    <nav epub:type=\"toc\" id=\"toc\">\n      <ol>\n{links}      </ol>\n    </nav>\n  </body>\n</html>\n",
        xhtml_head(book.lang, book.title)
    )
}

pub fn package_document(book: &BookExport) -> String {
    let lang = escape(book.lang);
    format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n\
         <package xmlns=\"http://www.idpf.org/2007/opf\" version=\"3.0\" unique-identifier=\"book-id\" \
         prefix=\"{CUSTOM_PREFIX} {CUSTOM_VOCABULARY}\" xml:lang=\"{lang}\">\n\
         \x20 <metadata xmlns:dc=\"http://purl.org/dc/elements/1.1/\">\n{}  </metadata>\n\
         \x20 <manifest>\n{}  </manifest>\n\
         \x20 <spine>\n{}  </spine>\n\
         </package>\n",
        package_metadata(book),
        package_items(book),
        package_spine(book)
    )
}

fn build_book(metadata: Metadata, chapters: Vec<EpubChapter>, cover: Option<String>) -> EpubBook {
    let custom = |key: &str| metadata.custom.get(key).cloned();
    let tags = match custom("tags") {
        Some(raw) => raw.split(',').map(str::to_string).collect(),
        None => metadata.subjects.clone(),
    };
    EpubBook {
        title: custom("title")
            .or_else(|| metadata.titles.first().cloned())
            .unwrap_or_default(),
        name: custom("name").unwrap_or_default(),
        author: custom("author").unwrap_or_else(|| metadata.creators.join(", ")),
        lang: custom("lang")
            .or_else(|| metadata.languages.first().cloned())
            .unwrap_or_default(),
        description: custom("description")
            .or_else(|| metadata.descriptions.first().cloned())
            .unwrap_or_default(),
        tags,
        cover,
        chapters,
    }
}

fn chapter_item_id(index: usize) -> String {
    format!("chapter-{}", index + 1)
}

fn escape(text: &str) -> String {
    let mut escaped = String::with_capacity(text.len());
    for char in text.chars() {
        match char {
            '&' => escaped.push_str("&amp;"),
            '<' => escaped.push_str("&lt;"),
            '>' => escaped.push_str("&gt;"),
            '"' => escaped.push_str("&quot;"),
            '\'' => escaped.push_str("&apos;"),
            other => escaped.push(other),
        }
    }
    escaped
}

fn metadata_line(element: &str, value: &str) -> String {
    format!("    <{element}>{}</{element}>\n", escape(value))
}

fn nav_link(chapter: &EpubChapter) -> String {
    format!(
        "        <li><a href=\"{}\">{}</a></li>\n",
        escape(&chapter.file),
        escape(&chapter.title)
    )
}

fn package_items(book: &BookExport) -> String {
    let mut items = format!(
        "    <item id=\"{NAV_ID}\" href=\"{NAV_ENTRY}\" media-type=\"{XHTML_MEDIA_TYPE}\" properties=\"nav\"/>\n"
    );
    if let Some(cover) = &book.cover {
        items.push_str(&format!(
            "    <item id=\"{COVER_ID}\" href=\"{}\" media-type=\"{}\" properties=\"cover-image\"/>\n",
            escape(cover.href),
            escape(cover.mime)
        ));
    }
    for (index, chapter) in book.chapters.iter().enumerate() {
        items.push_str(&format!(
            "    <item id=\"{}\" href=\"{}\" media-type=\"{XHTML_MEDIA_TYPE}\"/>\n",
            chapter_item_id(index),
            escape(&chapter.file)
        ));
    }
    items
}

fn package_metadata(book: &BookExport) -> String {
    let mut lines = format!(
        "    <dc:identifier id=\"book-id\">{}</dc:identifier>\n",
        escape(book.identifier)
    );
    lines.push_str(&metadata_line("dc:title", book.title));
    lines.push_str(&metadata_line("dc:language", book.lang));
    if !book.author.is_empty() {
        lines.push_str(&metadata_line("dc:creator", book.author));
    }
    if !book.description.is_empty() {
        lines.push_str(&metadata_line("dc:description", book.description));
    }
    for tag in book.tags {
        lines.push_str(&metadata_line("dc:subject", tag));
    }
    if !book.name.is_empty() {
        lines.push_str(&format!(
            "    <meta property=\"{CUSTOM_PREFIX}name\">{}</meta>\n",
            escape(book.name)
        ));
    }
    lines.push_str(&format!(
        "    <meta property=\"dcterms:modified\">{}</meta>\n",
        escape(book.modified)
    ));
    if book.cover.is_some() {
        lines.push_str(&format!(
            "    <meta name=\"cover\" content=\"{COVER_ID}\"/>\n"
        ));
    }
    lines
}

fn package_spine(book: &BookExport) -> String {
    (0..book.chapters.len())
        .map(|index| format!("    <itemref idref=\"{}\"/>\n", chapter_item_id(index)))
        .collect()
}

fn xhtml_head(lang: &str, title: &str) -> String {
    let lang = escape(lang);
    format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n\
         <!DOCTYPE html>\n\
         <html xmlns=\"http://www.w3.org/1999/xhtml\" xmlns:epub=\"http://www.idpf.org/2007/ops\" \
         lang=\"{lang}\" xml:lang=\"{lang}\">\n\
         \x20 <head>\n\
         \x20   <title>{}</title>\n\
         \x20 </head>\n",
        escape(title)
    )
}

fn xml_source(text: &str) -> String {
    text.replace("&nbsp;", "&#160;")
}

fn read_text(read: &mut EntryReader, name: &str) -> Result<String, String> {
    let bytes = read(name)?;
    let text = String::from_utf8(bytes).map_err(|_| format!("{name} is not valid UTF-8"))?;
    Ok(text.trim_start_matches('\u{feff}').to_string())
}

fn parse<'a>(text: &'a str, name: &str) -> Result<Document<'a>, String> {
    let options = ParsingOptions {
        allow_dtd: true,
        ..ParsingOptions::default()
    };
    Document::parse_with_options(text, options).map_err(|error| format!("{name}: {error}"))
}

fn rootfile_path(container: &str) -> Result<String, String> {
    let document = parse(container, CONTAINER_ENTRY)?;
    document
        .descendants()
        .find(|node| is_element(node, "rootfile"))
        .and_then(|node| node.attribute("full-path"))
        .map(str::to_string)
        .ok_or_else(|| format!("{CONTAINER_ENTRY} names no package document"))
}

fn is_element(node: &Node, name: &str) -> bool {
    node.is_element() && node.tag_name().name() == name
}

fn node_text(node: &Node) -> String {
    node.descendants()
        .filter(Node::is_text)
        .filter_map(|text| text.text())
        .collect::<String>()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

fn read_metadata(opf: &Document) -> Metadata {
    let mut metadata = Metadata {
        titles: Vec::new(),
        creators: Vec::new(),
        languages: Vec::new(),
        descriptions: Vec::new(),
        subjects: Vec::new(),
        custom: HashMap::new(),
        cover_id: None,
    };
    let Some(section) = opf.descendants().find(|node| is_element(node, "metadata")) else {
        return metadata;
    };
    for node in section.children().filter(Node::is_element) {
        collect_metadata(&mut metadata, &node);
    }
    metadata
}

fn collect_metadata(metadata: &mut Metadata, node: &Node) {
    let value = match node.tag_name().name() {
        "description" => node
            .text()
            .map(|text| text.trim().to_string())
            .unwrap_or_default(),
        _ => node_text(node),
    };
    match node.tag_name().name() {
        "title" => push_value(&mut metadata.titles, value),
        "creator" => push_value(&mut metadata.creators, value),
        "language" => push_value(&mut metadata.languages, value),
        "description" => push_value(&mut metadata.descriptions, value),
        "subject" => push_value(&mut metadata.subjects, value),
        "meta" => collect_meta(metadata, node, value),
        _ => {}
    }
}

fn collect_meta(metadata: &mut Metadata, node: &Node, value: String) {
    if let Some(key) = node.attribute("property").and_then(custom_key) {
        insert_custom(metadata, key, value);
    } else if let Some(key) = node.attribute("name").and_then(custom_key) {
        let content = node.attribute("content").unwrap_or_default().to_string();
        insert_custom(metadata, key, content);
    } else if node.attribute("name") == Some("cover") {
        metadata.cover_id = node.attribute("content").map(str::to_string);
    }
}

fn custom_key(property: &str) -> Option<String> {
    property
        .trim()
        .strip_prefix(CUSTOM_PREFIX)
        .map(str::to_string)
}

fn insert_custom(metadata: &mut Metadata, key: String, value: String) {
    let value = value.trim().to_string();
    if !value.is_empty() {
        metadata.custom.entry(key).or_insert(value);
    }
}

fn push_value(values: &mut Vec<String>, value: String) {
    if !value.is_empty() {
        values.push(value);
    }
}

fn read_items(opf: &Document, base: &str) -> HashMap<String, Item> {
    let mut items = HashMap::new();
    for node in opf.descendants().filter(|node| is_element(node, "item")) {
        let (Some(id), Some(href)) = (node.attribute("id"), node.attribute("href")) else {
            continue;
        };
        let Some(path) = resolve_path(base, href) else {
            continue;
        };
        items.insert(
            id.to_string(),
            Item {
                href: path,
                media_type: node.attribute("media-type").unwrap_or_default().to_string(),
                properties: node.attribute("properties").unwrap_or_default().to_string(),
            },
        );
    }
    items
}

fn has_property(item: &Item, property: &str) -> bool {
    item.properties
        .split_whitespace()
        .any(|value| value == property)
}

fn read_spine(opf: &Document, items: &HashMap<String, Item>) -> Vec<String> {
    let mut files: Vec<String> = Vec::new();
    for node in opf.descendants().filter(|node| is_element(node, "itemref")) {
        let Some(item) = node.attribute("idref").and_then(|id| items.get(id)) else {
            continue;
        };
        let readable = XHTML_MEDIA_TYPES.contains(&item.media_type.as_str());
        if readable && !has_property(item, "nav") && !files.contains(&item.href) {
            files.push(item.href.clone());
        }
    }
    files
}

fn find_cover(metadata: &Metadata, items: &HashMap<String, Item>) -> Option<String> {
    let by_property = items
        .values()
        .find(|item| has_property(item, "cover-image"));
    let by_meta = metadata.cover_id.as_ref().and_then(|id| items.get(id));
    by_property.or(by_meta).map(|item| item.href.clone())
}

fn read_titles(
    read: &mut EntryReader,
    opf: &Document,
    items: &HashMap<String, Item>,
) -> HashMap<String, String> {
    let nav = items.values().find(|item| has_property(item, "nav"));
    let ncx_id = opf
        .descendants()
        .find(|node| is_element(node, "spine"))
        .and_then(|node| node.attribute("toc"));
    let ncx = ncx_id.and_then(|id| items.get(id)).or_else(|| {
        items
            .values()
            .find(|item| item.media_type == NAV_MEDIA_TYPE)
    });
    let mut titles = HashMap::new();
    if let Some(item) = nav {
        titles.extend(read_nav_titles(read, item));
    }
    if titles.is_empty()
        && let Some(item) = ncx
    {
        titles.extend(read_ncx_titles(read, item));
    }
    titles
}

fn read_nav_titles(read: &mut EntryReader, item: &Item) -> Vec<(String, String)> {
    let Ok(text) = read_text(read, &item.href) else {
        return Vec::new();
    };
    let source = xml_source(&text);
    let Ok(document) = parse(&source, &item.href) else {
        return Vec::new();
    };
    let base = directory_of(&item.href);
    let toc = document.descendants().find(|node| {
        is_element(node, "nav")
            && node
                .attributes()
                .any(|attribute| attribute.name() == "type" && attribute.value().contains("toc"))
    });
    let Some(toc) = toc else {
        return Vec::new();
    };
    toc.descendants()
        .filter(|node| is_element(node, "a"))
        .filter_map(|node| link_title(&base, node.attribute("href")?, node_text(&node)))
        .collect()
}

fn read_ncx_titles(read: &mut EntryReader, item: &Item) -> Vec<(String, String)> {
    let Ok(text) = read_text(read, &item.href) else {
        return Vec::new();
    };
    let Ok(document) = parse(&text, &item.href) else {
        return Vec::new();
    };
    let base = directory_of(&item.href);
    document
        .descendants()
        .filter(|node| is_element(node, "navPoint"))
        .filter_map(|point| {
            let label = point
                .children()
                .find(|node| is_element(node, "navLabel"))
                .map(|node| node_text(&node))?;
            let target = point.children().find(|node| is_element(node, "content"))?;
            link_title(&base, target.attribute("src")?, label)
        })
        .collect()
}

fn link_title(base: &str, href: &str, title: String) -> Option<(String, String)> {
    let path = resolve_path(base, href.split('#').next().unwrap_or_default())?;
    (!title.is_empty()).then_some((path, title))
}

fn name_chapters(
    read: &mut EntryReader,
    spine: Vec<String>,
    titles: &HashMap<String, String>,
) -> Vec<EpubChapter> {
    spine
        .into_iter()
        .enumerate()
        .map(|(index, file)| {
            let title = titles
                .get(&file)
                .cloned()
                .or_else(|| heading_of(read, &file))
                .unwrap_or_else(|| format!("Chapter {}", index + 1));
            EpubChapter { file, title }
        })
        .collect()
}

fn heading_of(read: &mut EntryReader, file: &str) -> Option<String> {
    let text = read_text(read, file).ok()?;
    let source = xml_source(&text);
    let document = parse(&source, file).ok()?;
    document
        .descendants()
        .find(|node| node.is_element() && HEADINGS.contains(&node.tag_name().name()))
        .map(|node| node_text(&node))
        .filter(|title| !title.is_empty())
}

fn directory_of(path: &str) -> String {
    path.rsplit_once('/')
        .map(|(directory, _)| directory.to_string())
        .unwrap_or_default()
}

pub fn resolve_path(base: &str, href: &str) -> Option<String> {
    let decoded = percent_decode(href)?;
    if decoded.contains("://") || decoded.starts_with('/') {
        return None;
    }
    let mut parts: Vec<&str> = base.split('/').filter(|part| !part.is_empty()).collect();
    for part in decoded.split('/') {
        match part {
            "" | "." => {}
            ".." => {
                parts.pop()?;
            }
            other => parts.push(other),
        }
    }
    Some(parts.join("/"))
}

fn percent_decode(value: &str) -> Option<String> {
    let bytes = value.as_bytes();
    let mut decoded = Vec::with_capacity(bytes.len());
    let mut index = 0;
    while index < bytes.len() {
        if bytes[index] == b'%' {
            let hex = value.get(index + 1..index + 3)?;
            decoded.push(u8::from_str_radix(hex, 16).ok()?);
            index += 3;
        } else {
            decoded.push(bytes[index]);
            index += 1;
        }
    }
    String::from_utf8(decoded).ok()
}

#[derive(Default)]
struct TextCollector {
    lines: Vec<String>,
    current: String,
}

impl TextCollector {
    fn flush(&mut self) {
        let line = self
            .current
            .split_whitespace()
            .collect::<Vec<_>>()
            .join(" ");
        self.current.clear();
        if !line.is_empty() {
            self.lines.push(line);
        }
    }

    fn is_blank(&self) -> bool {
        self.lines.is_empty() && self.current.trim().is_empty()
    }

    fn walk(&mut self, node: Node) {
        for child in node.children() {
            if child.is_text() {
                self.current.push_str(child.text().unwrap_or_default());
            } else if child.is_element() {
                self.visit(child);
            }
        }
    }

    fn visit(&mut self, element: Node) {
        let name = element.tag_name().name();
        if SKIPPED_ELEMENTS.contains(&name) {
            return;
        }
        if HEADINGS.contains(&name) && self.is_blank() {
            return;
        }
        if name == "br" {
            self.flush();
            return;
        }
        let block = BLOCK_ELEMENTS.contains(&name) || HEADINGS.contains(&name);
        if block {
            self.flush();
        }
        self.walk(element);
        if block {
            self.flush();
        }
    }
}
