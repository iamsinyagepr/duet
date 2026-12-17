package main

import (
	"path"
	"sort"
	"strconv"
	"strings"

	"github.com/iamsinyagepr/duet/project"
)

// appPictures are the kinds of public/ file the app carries: the pictures
// Image(src: "/images/x.png") draws (Flutter's own decoders; not SVG).
var appPictures = map[string]bool{".png": true, ".jpg": true, ".jpeg": true, ".webp": true, ".gif": true, ".bmp": true}

// withPublicPictures adds the project's public/ pictures to its Flutter app,
// at public/<path> as the website serves them at /<path>, and lists their
// folders in pubspec.yaml's assets: the Dart runtime loads "/images/x.png"
// from the asset public/images/x.png (studioImageProvider).
func withPublicPictures(loaded *project.Loaded, files []outFile) ([]outFile, error) {
	public, err := publicFiles(loaded.Dir)
	if err != nil {
		return nil, err
	}
	folders := map[string]bool{}
	for _, f := range public {
		if !appPictures[strings.ToLower(path.Ext(f.Path))] {
			continue
		}
		files = append(files, f)
		folders[path.Dir(f.Path)+"/"] = true
	}
	if len(folders) == 0 {
		return files, nil
	}
	list := make([]string, 0, len(folders))
	for folder := range folders {
		list = append(list, folder)
	}
	sort.Strings(list)
	block := "  # The project's public/ pictures: Image(src: \"/images/x.png\") draws public/images/x.png.\n  assets:\n"
	for _, folder := range list {
		block += "    - " + strconv.Quote(folder) + "\n"
	}
	for i, f := range files {
		if f.Path == "pubspec.yaml" {
			const flutter = "\nflutter:\n"
			at := strings.LastIndex(f.Content, flutter)
			if at < 0 {
				break
			}
			at += len(flutter)
			files[i].Content = f.Content[:at] + block + f.Content[at:]
		}
	}
	return files, nil
}
