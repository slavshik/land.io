//! Installing a level's field outline.

use crate::components::*;
use crate::field::Field;

use super::GameEngine;
use super::roster::spawn_fits;

impl GameEngine {
    /// Replace the field with a convex outline (flat `x, y` pairs) that fits
    /// inside the grid's world, and start everyone over inside it. Returns
    /// false, changing nothing, if the outline is not convex or does not fit.
    pub fn set_field(&mut self, flat: &[f32]) -> bool {
        if !flat.len().is_multiple_of(2) {
            return false;
        }
        let half = self.grid.world_extent() * 0.5;
        let points: Vec<[f32; 2]> = flat.as_chunks::<2>().0.to_vec();
        if points.iter().any(|p| p[0].abs() > half || p[1].abs() > half) {
            return false;
        }
        let Some(field) = Field::convex(points) else {
            return false;
        };
        self.field = field;
        self.spawn_fits = spawn_fits(&self.grid, &self.field);
        self.collectibles.clear();

        // Every zone may now hang over the edge, so everyone starts again.
        for &entity in &self.player_entities {
            if let Ok(state) = self.world.get::<&PlayerState>(entity) {
                self.grid.clear_owner(state.id);
                self.grid.clear_player_trail(state.id);
            }
        }
        for idx in 0..self.player_entities.len() {
            let entity = self.player_entities[idx];
            if idx == 0 && self.world.get::<&HumanPlayer>(entity).is_ok() {
                self.respawn();
            } else {
                self.respawn_bot(entity, idx);
            }
        }
        self.grid_dirty = true;
        true
    }

    /// A circular field filling the world, as a `segments`-gon.
    pub fn set_field_circle(&mut self, segments: u32) -> bool {
        let r = self.grid.world_extent() * 0.5;
        let flat: Vec<f32> = Field::circle(r, segments as usize)
            .points
            .iter()
            .flat_map(|p| [p[0], p[1]])
            .collect();
        self.set_field(&flat)
    }

    /// Area of the playing field, the denominator of every "share of the
    /// map" figure.
    pub fn field_area(&self) -> f32 {
        self.field.area.max(f32::EPSILON)
    }
}
