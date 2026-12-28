//! Classification of land by temperature and rainfall.

/// The numbering is part of the save and rendering format: only ever append.
#[repr(u8)]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Biome {
    Ocean = 0,
    Lake = 1,
    IceSheet = 2,
    Tundra = 3,
    BorealForest = 4,
    TemperateForest = 5,
    TemperateRainforest = 6,
    Grassland = 7,
    Shrubland = 8,
    ColdDesert = 9,
    HotDesert = 10,
    Savanna = 11,
    TropicalForest = 12,
    TropicalRainforest = 13,
    AlpineRock = 14,
    Wetland = 15,
}

/// `temperature` is the yearly mean in Celsius, `rain` is in millimetres,
/// `elevation` in metres and `slope` in metres per cell.
pub fn classify(temperature: f32, swing: f32, rain: f32, elevation: f32, slope: f32) -> Biome {
    // Trees need a warm enough summer, whatever the yearly mean.
    let summer = temperature + swing;
    if summer < 3.5 {
        return Biome::IceSheet;
    }
    if summer < 9.0 {
        return if elevation > 900.0 || slope > 130.0 { Biome::AlpineRock } else { Biome::Tundra };
    }
    if slope > 330.0 && elevation > 1500.0 {
        return Biome::AlpineRock;
    }
    // Warm places lose more water, so the same rain supports less.
    let demand = 21.0 * (temperature + 8.0).max(4.0);
    let wetness = rain / demand;
    if elevation < 40.0 && slope < 5.0 && wetness > 2.6 {
        return Biome::Wetland;
    }
    if temperature < 3.0 {
        return match wetness {
            w if w < 0.6 => Biome::ColdDesert,
            w if w < 1.3 => Biome::Grassland,
            _ => Biome::BorealForest,
        };
    }
    if temperature < 17.5 {
        return match wetness {
            w if w < 0.45 => Biome::ColdDesert,
            w if w < 0.85 => Biome::Shrubland,
            w if w < 1.35 => Biome::Grassland,
            w if w < 3.4 => Biome::TemperateForest,
            _ => Biome::TemperateRainforest,
        };
    }
    match wetness {
        w if w < 0.5 => Biome::HotDesert,
        w if w < 0.85 => Biome::Shrubland,
        w if w < 1.6 => Biome::Savanna,
        w if w < 2.8 => Biome::TropicalForest,
        _ => Biome::TropicalRainforest,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn familiar_places_get_familiar_biomes() {
        let cases = [
            ("Sahara", 26.0, 8.0, 40.0, Biome::HotDesert),
            ("Amazon", 27.0, 1.0, 2600.0, Biome::TropicalRainforest),
            ("Serengeti", 22.0, 2.0, 850.0, Biome::Savanna),
            ("Paris", 12.0, 8.0, 640.0, Biome::TemperateForest),
            ("Kansas", 13.0, 14.0, 520.0, Biome::Grassland),
            ("Siberian taiga", -4.0, 24.0, 480.0, Biome::BorealForest),
            ("Svalbard", -5.0, 11.0, 200.0, Biome::Tundra),
            ("Antarctica", -40.0, 15.0, 50.0, Biome::IceSheet),
        ];
        for (name, temperature, swing, rain, expected) in cases {
            assert_eq!(classify(temperature, swing, rain, 200.0, 10.0), expected, "{name}");
        }
    }
}
