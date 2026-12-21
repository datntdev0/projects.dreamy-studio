use super::*;

mod audio_job_percent {
    use super::*;

    #[test]
    fn floors_the_share_of_finished_segments() {
        assert_eq!(percent(1, 3), 33);
        assert_eq!(percent(2, 3), 66);
    }

    #[test]
    fn is_full_once_every_segment_finished() {
        assert_eq!(percent(3, 3), 100);
    }

    #[test]
    fn is_zero_before_any_segment_finished() {
        assert_eq!(percent(0, 4), 0);
    }

    #[test]
    fn is_zero_for_a_unit_without_segments() {
        assert_eq!(percent(0, 0), 0);
    }
}
