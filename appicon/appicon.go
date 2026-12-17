// Package appicon makes a project's icons from one picture (duet.json's
// icon, a PNG or JPEG in public/): the website's favicon and manifest icons,
// and the app's launcher icons for Android and iOS.
package appicon

import (
	"bytes"
	"errors"
	"fmt"
	"image"
	"image/color"
	"image/draw"
	_ "image/jpeg"
	"image/png"
	"math"
	"os"
	"strings"
)

// Load is the picture at path: a PNG or a JPEG.
func Load(path string) (image.Image, error) {
	raw, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	return Decode(raw)
}

// Decode is a PNG's or a JPEG's picture.
func Decode(raw []byte) (image.Image, error) {
	img, format, err := image.Decode(bytes.NewReader(raw))
	if err != nil {
		return nil, errors.New("an icon is a PNG or a JPEG")
	}
	if format != "png" && format != "jpeg" {
		return nil, errors.New("an icon is a PNG or a JPEG")
	}
	return img, nil
}

// Advice is what's worth knowing about a picture as an icon: not square
// (it's fitted, centred), or small (it's enlarged, and blurs).
func Advice(img image.Image) []string {
	var notes []string
	b := img.Bounds()
	if b.Dx() != b.Dy() {
		notes = append(notes, fmt.Sprintf("It's %d × %d, not square: it's fitted into a square, centred.", b.Dx(), b.Dy()))
	}
	if side := min(b.Dx(), b.Dy()); side < 512 {
		notes = append(notes, fmt.Sprintf("It's small (%d px): 1024 × 1024 looks sharp everywhere.", side))
	}
	return notes
}

// Options are how an icon is drawn: Padding is the space around it, as a
// fraction of the size on each side (a maskable icon's safe zone); a
// Background fills behind it (iOS's icons can't be see-through).
type Options struct {
	Padding    float64
	Background color.Color
}

// Render is the picture as a size × size icon.
func Render(src image.Image, size int, o Options) *image.NRGBA {
	out := image.NewNRGBA(image.Rect(0, 0, size, size))
	if o.Background != nil {
		draw.Draw(out, out.Bounds(), &image.Uniform{o.Background}, image.Point{}, draw.Src)
	}
	inner := size - 2*int(math.Round(float64(size)*o.Padding))
	if inner < 1 {
		inner = 1
	}
	b := src.Bounds()
	// Fitted, keeping its shape, and centred.
	scale := float64(inner) / float64(max(b.Dx(), b.Dy()))
	w := max(1, int(math.Round(float64(b.Dx())*scale)))
	h := max(1, int(math.Round(float64(b.Dy())*scale)))
	scaled := resize(src, w, h)
	at := image.Pt((size-w)/2, (size-h)/2)
	draw.Draw(out, image.Rectangle{at, at.Add(image.Pt(w, h))}, scaled, image.Point{}, draw.Over)
	return out
}

// resize scales img to w × h: each pixel the average of the source pixels
// it covers (sampled on a grid fine enough for the scale), premultiplied.
func resize(img image.Image, w, h int) *image.NRGBA {
	src := image.NewNRGBA(img.Bounds())
	draw.Draw(src, src.Bounds(), img, img.Bounds().Min, draw.Src)
	b := src.Bounds()
	sx := float64(b.Dx()) / float64(w)
	sy := float64(b.Dy()) / float64(h)
	nx := min(8, max(1, int(math.Ceil(sx))))
	ny := min(8, max(1, int(math.Ceil(sy))))
	out := image.NewNRGBA(image.Rect(0, 0, w, h))
	for y := 0; y < h; y++ {
		for x := 0; x < w; x++ {
			var r, g, bl, a float64
			for j := 0; j < ny; j++ {
				for i := 0; i < nx; i++ {
					fx := (float64(x) + (float64(i)+0.5)/float64(nx)) * sx
					fy := (float64(y) + (float64(j)+0.5)/float64(ny)) * sy
					pr, pg, pb, pa := bilinear(src, fx-0.5, fy-0.5)
					r, g, bl, a = r+pr, g+pg, bl+pb, a+pa
				}
			}
			n := float64(nx * ny)
			if a == 0 {
				continue
			}
			out.SetNRGBA(x, y, color.NRGBA{
				R: clamp(r / a * 255), G: clamp(g / a * 255), B: clamp(bl / a * 255), A: clamp(a / n * 255),
			})
		}
	}
	return out
}

// bilinear is the premultiplied colour at (x, y), each 0..1.
func bilinear(img *image.NRGBA, x, y float64) (r, g, b, a float64) {
	bounds := img.Bounds()
	x0 := int(math.Floor(x))
	y0 := int(math.Floor(y))
	tx := x - float64(x0)
	ty := y - float64(y0)
	at := func(px, py int) (float64, float64, float64, float64) {
		px = min(max(px, 0), bounds.Dx()-1)
		py = min(max(py, 0), bounds.Dy()-1)
		c := img.NRGBAAt(bounds.Min.X+px, bounds.Min.Y+py)
		alpha := float64(c.A) / 255
		return float64(c.R) / 255 * alpha, float64(c.G) / 255 * alpha, float64(c.B) / 255 * alpha, alpha
	}
	for _, corner := range [4]struct {
		dx, dy int
		w      float64
	}{{0, 0, (1 - tx) * (1 - ty)}, {1, 0, tx * (1 - ty)}, {0, 1, (1 - tx) * ty}, {1, 1, tx * ty}} {
		cr, cg, cb, ca := at(x0+corner.dx, y0+corner.dy)
		r, g, b, a = r+cr*corner.w, g+cg*corner.w, b+cb*corner.w, a+ca*corner.w
	}
	return
}

func clamp(v float64) uint8 {
	return uint8(math.Max(0, math.Min(255, math.Round(v))))
}

// PNG is an icon's PNG.
func PNG(img image.Image) []byte {
	var out bytes.Buffer
	png.Encode(&out, img)
	return out.Bytes()
}

// ParseColor is a #rgb, #rrggbb or #rrggbbaa colour; white otherwise.
func ParseColor(hex string) color.Color {
	hex = strings.TrimPrefix(strings.TrimSpace(hex), "#")
	if len(hex) == 3 {
		hex = string([]byte{hex[0], hex[0], hex[1], hex[1], hex[2], hex[2]})
	}
	var r, g, b uint8
	if len(hex) >= 6 {
		if _, err := fmt.Sscanf(hex[:6], "%02x%02x%02x", &r, &g, &b); err == nil {
			return color.NRGBA{r, g, b, 255}
		}
	}
	return color.White
}

// File is a made icon: where it goes, and its PNG.
type File struct {
	Path string
	PNG  []byte
}

// Web is the website's icons, under public/: a favicon, and the manifest's
// (maskable ones padded on background, for the shapes phones cut them to).
func Web(src image.Image, background color.Color) []File {
	return []File{
		{"public/favicon.png", PNG(Render(src, 64, Options{}))},
		{"public/icons/Icon-192.png", PNG(Render(src, 192, Options{}))},
		{"public/icons/Icon-512.png", PNG(Render(src, 512, Options{}))},
		{"public/icons/Icon-maskable-192.png", PNG(Render(src, 192, Options{Padding: 0.1, Background: background}))},
		{"public/icons/Icon-maskable-512.png", PNG(Render(src, 512, Options{Padding: 0.1, Background: background}))},
	}
}

// Android is the app's launcher icons, by density, under android/.
func Android(src image.Image) []File {
	var files []File
	for _, d := range []struct {
		name string
		size int
	}{{"mdpi", 48}, {"hdpi", 72}, {"xhdpi", 96}, {"xxhdpi", 144}, {"xxxhdpi", 192}} {
		files = append(files, File{"android/app/src/main/res/mipmap-" + d.name + "/ic_launcher.png", PNG(Render(src, d.size, Options{}))})
	}
	return files
}
