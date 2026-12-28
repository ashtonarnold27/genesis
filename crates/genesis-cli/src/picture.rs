//! A plain software rendering, for judging geography without a browser.

use std::fs::File;
use std::io::{self, BufWriter};

use genesis_core::math::{lerp, unlerp};
use genesis_worldgen::World;

const BIOME_COLOURS: [[f32; 3]; 16] = [
    [20.0, 45.0, 66.0],
    [47.0, 104.0, 124.0],
    [228.0, 234.0, 238.0],
    [146.0, 142.0, 118.0],
    [62.0, 88.0, 70.0],
    [84.0, 112.0, 66.0],
    [54.0, 94.0, 66.0],
    [150.0, 152.0, 92.0],
    [158.0, 144.0, 98.0],
    [170.0, 156.0, 126.0],
    [212.0, 184.0, 134.0],
    [176.0, 160.0, 90.0],
    [86.0, 120.0, 58.0],
    [44.0, 90.0, 50.0],
    [128.0, 122.0, 114.0],
    [84.0, 108.0, 84.0],
];

pub fn save(world: &World, path: &str) -> io::Result<()> {
    let mut pixels = Vec::with_capacity(world.elevation.len() * 3);
    for i in 0..world.elevation.len() {
        let mut colour = BIOME_COLOURS[world.biome[i] as usize];
        if world.biome[i] == 0 {
            let depth = unlerp(0.0, -3500.0, world.elevation[i]).sqrt();
            for (c, (near, far)) in
                colour.iter_mut().zip([(52.0, 9.0), (118.0, 24.0), (134.0, 40.0)])
            {
                *c = lerp(near, far, depth);
            }
        } else {
            let slope = -(world.relief.slope_x[i] + world.relief.slope_y[i]) / 260.0;
            let light = 0.95 - 0.6 * slope / (1.0 + slope.abs());
            let light = light * lerp(0.55, 1.0, world.relief.sunlight[i]);
            colour = colour.map(|c| c * light);
        }
        pixels.extend(colour.map(|c| c.clamp(0.0, 255.0) as u8));
    }
    draw_rivers(world, &mut pixels);

    let file = BufWriter::new(File::create(path)?);
    let mut encoder =
        png::Encoder::new(file, world.elevation.width() as u32, world.elevation.height() as u32);
    encoder.set_color(png::ColorType::Rgb);
    encoder.set_depth(png::BitDepth::Eight);
    encoder.write_header()?.write_image_data(&pixels)?;
    Ok(())
}

fn draw_rivers(world: &World, pixels: &mut [u8]) {
    let width = world.elevation.width();
    let mut start = 0;
    for &length in &world.rivers.lengths {
        let end = start + length as usize * 3;
        let path = &world.rivers.points[start..end];
        start = end;
        for pair in path.windows(6).step_by(3) {
            for step in 0..4 {
                let t = step as f32 / 4.0;
                let x = lerp(pair[0], pair[3], t) as usize;
                let y = lerp(pair[1], pair[4], t) as usize;
                let strength = unlerp(4.0, 60.0, pair[2]).sqrt();
                let at = (y * width + x) * 3;
                let Some(pixel) = pixels.get_mut(at..at + 3) else { continue };
                for (p, water) in pixel.iter_mut().zip([62.0, 118.0, 144.0]) {
                    *p = lerp(f32::from(*p), water, strength * 0.5) as u8;
                }
            }
        }
    }
}
