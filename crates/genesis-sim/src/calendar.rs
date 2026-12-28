//! The calendar: twelve months of thirty days.

pub const DAYS_PER_MONTH: u64 = 30;
pub const DAYS_PER_YEAR: u64 = 360;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Date {
    /// Counted from 1.
    pub year: u64,
    /// `0..12`. Month 0 is midwinter in the north.
    pub month: u64,
    /// Counted from 1.
    pub day: u64,
}

impl Date {
    /// Worlds begin on the first day of spring (month 2).
    pub fn from_tick(tick: u64) -> Self {
        let days = tick + 2 * DAYS_PER_MONTH;
        Self {
            year: days / DAYS_PER_YEAR + 1,
            month: days % DAYS_PER_YEAR / DAYS_PER_MONTH,
            day: days % DAYS_PER_MONTH + 1,
        }
    }
}

/// Day of the year for a tick, from 0 at midwinter.
pub fn day_of_year(tick: u64) -> u64 {
    (tick + 2 * DAYS_PER_MONTH) % DAYS_PER_YEAR
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn years_roll_over_after_month_eleven() {
        assert_eq!(Date::from_tick(0), Date { year: 1, month: 2, day: 1 });
        assert_eq!(Date::from_tick(299), Date { year: 1, month: 11, day: 30 });
        assert_eq!(Date::from_tick(300), Date { year: 2, month: 0, day: 1 });
    }
}
