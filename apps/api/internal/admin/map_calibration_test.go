package admin

import "testing"

func TestCalibrationInputValidate(t *testing.T) {
	cases := []struct {
		name    string
		input   calibrationInput
		wantErr bool
	}{
		{"valid", calibrationInput{MinX: -100, MaxX: 100, MinY: -50, MaxY: 50}, false},
		{"minX equal maxX", calibrationInput{MinX: 0, MaxX: 0, MinY: -50, MaxY: 50}, true},
		{"minX greater than maxX", calibrationInput{MinX: 100, MaxX: -100, MinY: -50, MaxY: 50}, true},
		{"minY equal maxY", calibrationInput{MinX: -100, MaxX: 100, MinY: 0, MaxY: 0}, true},
		{"minY greater than maxY", calibrationInput{MinX: -100, MaxX: 100, MinY: 50, MaxY: -50}, true},
	}

	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			err := c.input.validate()
			if c.wantErr && err == nil {
				t.Fatal("expected an error, got nil")
			}
			if !c.wantErr && err != nil {
				t.Fatalf("unexpected error: %v", err)
			}
		})
	}
}
