//! A dense two-dimensional field.

use std::ops::{Index, IndexMut};

/// The eight neighbours as `(dx, dy, distance)`, clockwise from the east.
pub const NEIGHBOURS: [(i32, i32, f32); 8] = [
    (1, 0, 1.0),
    (1, 1, std::f32::consts::SQRT_2),
    (0, 1, 1.0),
    (-1, 1, std::f32::consts::SQRT_2),
    (-1, 0, 1.0),
    (-1, -1, std::f32::consts::SQRT_2),
    (0, -1, 1.0),
    (1, -1, std::f32::consts::SQRT_2),
];

/// Row-major values, addressed by flat index for speed in hot loops.
#[derive(Clone, Debug, PartialEq)]
pub struct Grid<T> {
    width: usize,
    height: usize,
    data: Vec<T>,
}

impl<T: Clone> Grid<T> {
    pub fn filled(width: usize, height: usize, value: T) -> Self {
        Self { width, height, data: vec![value; width * height] }
    }
}

impl<T> Grid<T> {
    /// Builds a grid by calling `f(x, y)` for every cell in row order.
    pub fn from_fn(width: usize, height: usize, mut f: impl FnMut(usize, usize) -> T) -> Self {
        let mut data = Vec::with_capacity(width * height);
        for y in 0..height {
            for x in 0..width {
                data.push(f(x, y));
            }
        }
        Self { width, height, data }
    }

    pub fn width(&self) -> usize {
        self.width
    }

    pub fn height(&self) -> usize {
        self.height
    }

    pub fn len(&self) -> usize {
        self.data.len()
    }

    pub fn is_empty(&self) -> bool {
        self.data.is_empty()
    }

    pub fn data(&self) -> &[T] {
        &self.data
    }

    pub fn data_mut(&mut self) -> &mut [T] {
        &mut self.data
    }

    #[inline]
    pub fn index_of(&self, x: usize, y: usize) -> usize {
        y * self.width + x
    }

    #[inline]
    pub fn position(&self, index: usize) -> (usize, usize) {
        (index % self.width, index / self.width)
    }

    pub fn is_border(&self, index: usize) -> bool {
        let (x, y) = self.position(index);
        x == 0 || y == 0 || x + 1 == self.width || y + 1 == self.height
    }

    /// The neighbour in direction `k` of [`NEIGHBOURS`], if it is on the map.
    #[inline]
    pub fn neighbour(&self, index: usize, k: usize) -> Option<usize> {
        let (x, y) = self.position(index);
        let nx = x as i32 + NEIGHBOURS[k].0;
        let ny = y as i32 + NEIGHBOURS[k].1;
        let inside =
            nx >= 0 && ny >= 0 && (nx as usize) < self.width && (ny as usize) < self.height;
        inside.then(|| ny as usize * self.width + nx as usize)
    }

    /// The value at the nearest cell inside the map.
    #[inline]
    pub fn clamped(&self, x: i32, y: i32) -> &T {
        let x = x.clamp(0, self.width as i32 - 1) as usize;
        let y = y.clamp(0, self.height as i32 - 1) as usize;
        &self.data[y * self.width + x]
    }
}

impl Grid<f32> {
    /// Bilinear interpolation at a position measured in cells.
    #[inline]
    pub fn sample(&self, x: f32, y: f32) -> f32 {
        let x = x.clamp(0.0, (self.width - 1) as f32);
        let y = y.clamp(0.0, (self.height - 1) as f32);
        let (x0, y0) = (x as usize, y as usize);
        let (x1, y1) = ((x0 + 1).min(self.width - 1), (y0 + 1).min(self.height - 1));
        let (fx, fy) = (x - x0 as f32, y - y0 as f32);
        let (row0, row1) = (y0 * self.width, y1 * self.width);
        let top = self.data[row0 + x0] + (self.data[row0 + x1] - self.data[row0 + x0]) * fx;
        let bottom = self.data[row1 + x0] + (self.data[row1 + x1] - self.data[row1 + x0]) * fx;
        top + (bottom - top) * fy
    }

    /// Stretches or shrinks to a new size, keeping the edges aligned.
    pub fn resized(&self, width: usize, height: usize) -> Self {
        let sx = self.width as f32 / width as f32;
        let sy = self.height as f32 / height as f32;
        Self::from_fn(width, height, |x, y| {
            self.sample((x as f32 + 0.5) * sx - 0.5, (y as f32 + 0.5) * sy - 0.5)
        })
    }

    /// Three box blurs, which together closely match a Gaussian. The cost does
    /// not depend on the radius.
    pub fn blurred(&self, radius: usize) -> Self {
        let mut current = self.clone();
        for _ in 0..3 {
            current = current.box_blur_rows(radius).transposed();
            current = current.box_blur_rows(radius).transposed();
        }
        current
    }

    fn box_blur_rows(&self, radius: usize) -> Self {
        let mut out = self.clone();
        let (w, r) = (self.width as i32, radius as i32);
        let scale = 1.0 / (2 * r + 1) as f32;
        for (source, target) in self.data.chunks(self.width).zip(out.data.chunks_mut(self.width)) {
            let at = |x: i32| source[x.clamp(0, w - 1) as usize];
            let mut sum: f32 = (-r..=r).map(at).sum();
            for (x, slot) in target.iter_mut().enumerate() {
                *slot = sum * scale;
                sum += at(x as i32 + r + 1) - at(x as i32 - r);
            }
        }
        out
    }

    fn transposed(&self) -> Self {
        Self::from_fn(self.height, self.width, |x, y| self.data[x * self.width + y])
    }
}

impl<T> Index<usize> for Grid<T> {
    type Output = T;

    #[inline]
    fn index(&self, index: usize) -> &T {
        &self.data[index]
    }
}

impl<T> IndexMut<usize> for Grid<T> {
    #[inline]
    fn index_mut(&mut self, index: usize) -> &mut T {
        &mut self.data[index]
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn neighbours_stop_at_the_edge() {
        let grid = Grid::filled(4, 3, 0);
        let count = |i| (0..8).filter(|&k| grid.neighbour(i, k).is_some()).count();
        assert_eq!(count(0), 3);
        assert_eq!(count(1), 5);
        assert_eq!(count(5), 8);
        assert_eq!(count(11), 3);
    }

    #[test]
    fn resizing_a_flat_field_changes_nothing() {
        let grid = Grid::filled(8, 6, 2.5);
        assert!(grid.resized(16, 12).data().iter().all(|&v| v == 2.5));
    }

    #[test]
    fn blur_keeps_the_average() {
        let mut grid = Grid::filled(41, 41, 0.0);
        let centre = grid.index_of(20, 20);
        grid[centre] = 100.0;
        let blurred = grid.blurred(3);
        let total: f32 = blurred.data().iter().sum();
        assert!((total - 100.0).abs() < 0.1);
        assert!(blurred[centre] < 10.0);
    }
}
