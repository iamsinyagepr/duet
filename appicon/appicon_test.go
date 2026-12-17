package appicon

import (
	"bytes"
	"image"
	"image/color"
	"image/png"
	"testing"
)

func TestRender(t *testing.T) {
	// A wide red picture: fitted into the square, centred, the rest clear.
	src := image.NewNRGBA(image.Rect(0, 0, 400, 200))
	for y := 0; y < 200; y++ {
		for x := 0; x < 400; x++ {
			src.SetNRGBA(x, y, color.NRGBA{255, 0, 0, 255})
		}
	}
	icon := Render(src, 100, Options{})
	if got := icon.NRGBAAt(50, 50); got != (color.NRGBA{255, 0, 0, 255}) {
		t.Errorf("middle: %v", got)
	}
	if got := icon.NRGBAAt(50, 5); got.A != 0 {
		t.Errorf("above the picture: %v, want clear", got)
	}
	padded := Render(src, 100, Options{Padding: 0.1, Background: color.White})
	if got := padded.NRGBAAt(2, 50); got != (color.NRGBA{255, 255, 255, 255}) {
		t.Errorf("padding: %v, want the background", got)
	}
	if len(Advice(src)) != 2 {
		t.Errorf("advice: %v", Advice(src))
	}
	decoded, err := png.Decode(bytes.NewReader(PNG(icon)))
	if err != nil || decoded.Bounds().Dx() != 100 {
		t.Errorf("PNG: %v", err)
	}
	if len(Web(src, color.White)) != 5 || len(Android(src)) != 5 {
		t.Error("the icon sets")
	}
	if c := ParseColor("#d99937").(color.NRGBA); c.R != 0xd9 || c.G != 0x99 || c.B != 0x37 {
		t.Errorf("ParseColor: %v", c)
	}
}
