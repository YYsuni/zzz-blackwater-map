use std::path::PathBuf;

use blackwater_desktop_lib::vision::matcher::MapWorldIndex;
use blackwater_desktop_lib::vision::route_optimizer::RouteOptimizer;
use blackwater_desktop_lib::vision::{bgr_to_hsv_pixel, distance_transform_l2};

fn repo_root() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .ancestors()
        .nth(3)
        .unwrap()
        .to_path_buf()
}

#[test]
fn unit_primitives_and_world_index_load() {
    // Verify OpenCV HSV convention: pure yellow (BGR=0,255,255) -> H=30, S=255, V=255
    assert_eq!(bgr_to_hsv_pixel(0, 255, 255), [30, 255, 255]);
    // Pure red (BGR=0,0,255) -> H=0, S=255, V=255
    assert_eq!(bgr_to_hsv_pixel(0, 0, 255), [0, 255, 255]);
    // Pure green (BGR=0,255,0) -> H=60, S=255, V=255
    assert_eq!(bgr_to_hsv_pixel(0, 255, 0), [60, 255, 255]);

    // Verify exact Euclidean distance transform
    let mut mask = vec![false; 25];
    mask[12] = true; // center (2, 2) of 5x5
    let dt = distance_transform_l2(&mask, 5, 5);
    assert!((dt[12] - 0.0).abs() < 1e-5);
    assert!((dt[13] - 1.0).abs() < 1e-5);
    assert!((dt[0] - (8.0f32).sqrt()).abs() < 1e-4);

    // Load all 9 map slices + geometry + verified links + features
    let idx = MapWorldIndex::load(&repo_root(), "v1.0.0", 8.0).expect("load MapWorldIndex");
    assert_eq!(idx.slices.len(), 9, "expected 9 sublayer slices");
    assert!(!idx.verified_links.is_empty(), "expected verified links");
    assert!(!idx.loot_items.is_empty(), "expected loot items");
    let _opt = RouteOptimizer::new(&idx);
}
