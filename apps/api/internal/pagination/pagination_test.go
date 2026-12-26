package pagination

import "testing"

func TestParsePositiveInt(t *testing.T) {
	cases := []struct {
		raw      string
		fallback int
		want     int
	}{
		{"", 10, 10},
		{"5", 10, 5},
		{"0", 10, 10},
		{"-3", 10, 10},
		{"not-a-number", 10, 10},
		{"42", 1, 42},
	}

	for _, c := range cases {
		got := ParsePositiveInt(c.raw, c.fallback)
		if got != c.want {
			t.Fatalf("ParsePositiveInt(%q, %d) = %d, want %d", c.raw, c.fallback, got, c.want)
		}
	}
}

func TestClamp(t *testing.T) {
	cases := []struct {
		value, max, want int
	}{
		{5, 100, 5},
		{150, 100, 100},
		{100, 100, 100},
	}

	for _, c := range cases {
		if got := Clamp(c.value, c.max); got != c.want {
			t.Fatalf("Clamp(%d, %d) = %d, want %d", c.value, c.max, got, c.want)
		}
	}
}

func TestOffset(t *testing.T) {
	cases := []struct {
		page, pageSize, want int
	}{
		{1, 20, 0},
		{2, 20, 20},
		{3, 10, 20},
	}

	for _, c := range cases {
		if got := Offset(c.page, c.pageSize); got != c.want {
			t.Fatalf("Offset(%d, %d) = %d, want %d", c.page, c.pageSize, got, c.want)
		}
	}
}
