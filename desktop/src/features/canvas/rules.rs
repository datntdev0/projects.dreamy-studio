use crate::features::canvas::models::CanvasGraph;
use crate::features::canvas::models::CanvasGroup;
use crate::features::canvas::models::CanvasLink;
use crate::features::canvas::models::CanvasNode;
use crate::features::canvas::models::CanvasView;
use crate::features::project::models::ProjectError;
use crate::features::project::models::ProjectResult;
use crate::features::scripting::files::require_safe_id;
use std::collections::BTreeSet;

const MAX_NODES: usize = 500;
const MAX_LINKS: usize = 2000;
const MAX_GROUPS: usize = 200;
const MAX_VERSIONS: usize = 50;

pub fn require_valid_graph(graph: &CanvasGraph) -> ProjectResult<()> {
    require_count("nodes", graph.nodes.len(), MAX_NODES)?;
    require_count("links", graph.links.len(), MAX_LINKS)?;
    require_count("groups", graph.groups.len(), MAX_GROUPS)?;
    let node_ids = require_unique_ids("node", graph.nodes.iter().map(|node| &node.id))?;
    require_unique_ids("link", graph.links.iter().map(|link| &link.id))?;
    require_unique_ids("group", graph.groups.iter().map(|group| &group.id))?;
    for node in &graph.nodes {
        require_valid_node(node)?;
    }
    for link in &graph.links {
        require_valid_link(link, &node_ids)?;
    }
    for group in &graph.groups {
        require_valid_group(group)?;
    }
    graph.view.as_ref().map_or(Ok(()), require_valid_view)
}

fn require_count(label: &str, count: usize, max: usize) -> ProjectResult<()> {
    if count > max {
        return Err(ProjectError::invalid(format!(
            "canvas has {count} {label}, limit is {max}"
        )));
    }
    Ok(())
}

fn require_unique_ids<'a>(
    label: &str,
    ids: impl Iterator<Item = &'a String>,
) -> ProjectResult<BTreeSet<&'a str>> {
    let mut seen = BTreeSet::new();
    for id in ids {
        require_safe_id(label, id)?;
        if !seen.insert(id.as_str()) {
            return Err(ProjectError::invalid(format!(
                "{label} id {id:?} is duplicated"
            )));
        }
    }
    Ok(seen)
}

fn require_finite(label: &str, values: &[f64]) -> ProjectResult<()> {
    if values.iter().all(|value| value.is_finite()) {
        Ok(())
    } else {
        Err(ProjectError::invalid(format!(
            "{label} has a non-finite coordinate"
        )))
    }
}

fn require_valid_node(node: &CanvasNode) -> ProjectResult<()> {
    if node.kind.trim().is_empty() {
        return Err(ProjectError::invalid(format!(
            "node {:?} has no type",
            node.id
        )));
    }
    require_finite(&format!("node {:?}", node.id), &[node.x, node.y])?;
    require_count(
        &format!("versions on node {:?}", node.id),
        node.versions.len(),
        MAX_VERSIONS,
    )
}

fn require_valid_link(link: &CanvasLink, node_ids: &BTreeSet<&str>) -> ProjectResult<()> {
    for endpoint in [&link.from, &link.to] {
        if !node_ids.contains(endpoint.node.as_str()) {
            return Err(ProjectError::invalid(format!(
                "link {:?} points to missing node {:?}",
                link.id, endpoint.node
            )));
        }
    }
    Ok(())
}

fn require_valid_group(group: &CanvasGroup) -> ProjectResult<()> {
    let label = format!("group {:?}", group.id);
    require_finite(&label, &[group.x, group.y, group.w, group.h])?;
    if group.w < 0.0 || group.h < 0.0 {
        return Err(ProjectError::invalid(format!(
            "{label} has a negative size"
        )));
    }
    Ok(())
}

fn require_valid_view(view: &CanvasView) -> ProjectResult<()> {
    require_finite("view", &[view.x, view.y, view.scale])?;
    if view.scale <= 0.0 {
        return Err(ProjectError::invalid("view scale must be positive"));
    }
    Ok(())
}
