package appicon

import (
	"encoding/json"
	"image"
	"image/color"
	"os"
	"path/filepath"
	"strconv"
	"strings"
)

// IOSSet is where an iOS app's icons are (flutter create's).
const IOSSet = "ios/Runner/Assets.xcassets/AppIcon.appiconset"

// IOS is the app's icons for iOS: each its set (Contents.json) names, at its
// size and scale, on background (they can't be see-through).
func IOS(src image.Image, background color.Color, appDir string) ([]File, error) {
	raw, err := os.ReadFile(filepath.Join(appDir, filepath.FromSlash(IOSSet), "Contents.json"))
	if err != nil {
		return nil, err
	}
	var set struct {
		Images []struct {
			Size     string `json:"size"`
			Scale    string `json:"scale"`
			Filename string `json:"filename"`
		} `json:"images"`
	}
	if err := json.Unmarshal(raw, &set); err != nil {
		return nil, err
	}
	var files []File
	done := map[string]bool{}
	for _, each := range set.Images {
		if each.Filename == "" || done[each.Filename] {
			continue
		}
		points, err := strconv.ParseFloat(strings.SplitN(each.Size, "x", 2)[0], 64)
		scale, err2 := strconv.ParseFloat(strings.TrimSuffix(each.Scale, "x"), 64)
		if err != nil || err2 != nil {
			continue
		}
		done[each.Filename] = true
		size := int(points*scale + 0.5)
		files = append(files, File{IOSSet + "/" + each.Filename, PNG(Render(src, size, Options{Background: background}))})
	}
	return files, nil
}
