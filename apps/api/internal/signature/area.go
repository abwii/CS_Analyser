package signature

import (
	"strings"

	"github.com/wbach/cs-analyser/apps/api/internal/matchdata"
)

// Parts of a map, by the site they lead to.
const (
	AreaA   = "a"
	AreaMid = "mid"
	AreaB   = "b"
)

// siteShare is how close to a site, as a share of the way to the other one, a
// place belongs to its side.
const siteShare = 0.42

// Area tells which part of the map a place is in. It is empty when the place or
// a site is unknown, and for the spawns.
func (a Atlas) Area(zone string) string {
	at, known := a.centers[zone]
	siteA, knownA := a.centers["BombsiteA"]
	siteB, knownB := a.centers["BombsiteB"]
	switch {
	case strings.HasSuffix(zone, "Spawn"), !known, !knownA, !knownB:
		return ""
	case strings.Contains(zone, "Mid"):
		return AreaMid
	}
	toA, toB := matchdata.Distance(at, siteA), matchdata.Distance(at, siteB)
	switch {
	case toA < siteShare*(toA+toB):
		return AreaA
	case toB < siteShare*(toA+toB):
		return AreaB
	}
	return AreaMid
}
