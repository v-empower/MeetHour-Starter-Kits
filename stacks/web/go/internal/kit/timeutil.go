package kit

import (
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"
)

// Instants are milliseconds since the epoch, written as ISO-8601 UTC with milliseconds (2026-12-30T10:00:00.000Z), the
// format every kit backend answers with. The kit's clock is Kit.now, which tests replace to travel in time.

const isoLayout = "2006-01-02T15:04:05.000Z"

var isoInput = regexp.MustCompile(`(?i)^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?)?(Z|[+-]\d{2}:?\d{2})?$`)

func iso(ms int64) string { return time.UnixMilli(ms).UTC().Format(isoLayout) }

func (k *Kit) nowMs() int64 { return k.now().UnixMilli() }

// mustMs is a stored ISO time back to milliseconds (stored times are always valid).
func mustMs(value string) int64 {
	ms, _ := parseTime(value)
	return ms
}

// parseTime reads an ISO-8601 time from a request as milliseconds; ok is false when it is not one.
func parseTime(value any) (ms int64, ok bool) {
	s, isText := value.(string)
	if !isText {
		return 0, false
	}
	m := isoInput.FindStringSubmatch(strings.TrimSpace(s))
	if m == nil {
		return 0, false
	}
	n := func(v string) int { i, _ := strconv.Atoi(v); return i }
	year, month, day, hour, minute, second := n(m[1]), n(m[2]), n(m[3]), n(m[4]), n(m[5]), n(m[6])
	if month < 1 || month > 12 || day < 1 || day > daysIn(year, month) || hour > 23 || minute > 59 || second > 59 {
		return 0, false
	}
	micro := n((m[7] + "000000")[:6])
	loc := time.UTC
	if zone := strings.ToUpper(m[8]); zone != "" && zone != "Z" {
		digits := strings.ReplaceAll(zone[1:], ":", "")
		offset := n(digits[:2])*3600 + n(digits[2:])*60
		if offset >= 24*3600 {
			return 0, false
		}
		if zone[0] == '-' {
			offset = -offset
		}
		loc = time.FixedZone("", offset)
	}
	return time.Date(year, time.Month(month), day, hour, minute, second, micro*1000, loc).UnixMilli(), true
}

func daysIn(year, month int) int {
	return time.Date(year, time.Month(month)+1, 0, 0, 0, 0, 0, time.UTC).Day()
}

// validDate: "2026-12-30" and a day that exists.
func validDate(date string) bool {
	_, ok := parseTime(date)
	return ok && len(date) == 10
}

var zones sync.Map // name → *time.Location

// location is a time zone by its IANA name (KIT_TIMEZONE); ok is false for an unknown name.
func location(name string) (*time.Location, bool) {
	if l, ok := zones.Load(name); ok {
		return l.(*time.Location), true
	}
	if name == "" || name == "Local" {
		return nil, false
	}
	l, err := time.LoadLocation(name)
	if err != nil {
		return nil, false
	}
	zones.Store(name, l)
	return l, true
}

func zone(name string) *time.Location {
	if l, ok := location(name); ok {
		return l
	}
	return time.UTC
}

// local is the wall-clock time of an instant in a time zone.
func local(ms int64, tz string) time.Time { return time.UnixMilli(ms).In(zone(tz)) }

// zoned is a wall-clock time in a time zone ("2026-12-30", 9, 30, "Europe/Berlin") as milliseconds.
func zoned(date string, hour, minute int, tz string) int64 {
	y, _ := strconv.Atoi(date[0:4])
	m, _ := strconv.Atoi(date[5:7])
	d, _ := strconv.Atoi(date[8:10])
	return time.Date(y, time.Month(m), d, hour, minute, 0, 0, zone(tz)).UnixMilli()
}
