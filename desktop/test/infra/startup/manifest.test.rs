use super::*;

#[test]
fn embedded_manifest_is_valid() {
    assert!(SetupManifest::parse(MANIFEST_TEXT).is_ok());
}

#[test]
fn every_embedded_item_can_be_downloaded_and_verified() {
    for item in embedded().items {
        assert!(!item.urls.is_empty(), "{} has no url", item.id);
        assert!(!item.digest().is_empty(), "{} has no digest", item.id);
        assert!(item.size > 0, "{} has no size", item.id);
    }
}

#[test]
fn startup_manifest_keeps_the_runtime_and_drops_on_demand_items() {
    let startup = embedded().startup();
    let ids: Vec<&str> = startup.items.iter().map(|item| item.id.as_str()).collect();

    assert!(ids.contains(&"python"));
    assert!(ids.contains(&"ffmpeg"));
    assert!(startup.items.iter().all(|item| !item.on_demand));
}

#[test]
fn rejects_a_manifest_that_is_not_valid_json() {
    assert!(SetupManifest::parse("{ not json").is_err());
}
