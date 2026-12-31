// Small converters the pages use: an icon name to its Feather glyph, "has text" / "not null" for IsVisible, and "not".
using System.Globalization;
using MeetHourKit.Kit;

namespace MeetHourKit.Controls;

/// <summary>"video" → the Feather glyph (labels with FontFamily="Feather").</summary>
public sealed class IconConverter : IValueConverter
{
    public object Convert(object? value, Type targetType, object? parameter, CultureInfo culture) => FeatherIcons.Glyph(value as string ?? parameter as string);
    public object ConvertBack(object? value, Type targetType, object? parameter, CultureInfo culture) => throw new NotSupportedException();
}

/// <summary>True when the value is a non-empty string, or any other non-null value (a list: not empty).</summary>
public sealed class HasValueConverter : IValueConverter
{
    public object Convert(object? value, Type targetType, object? parameter, CultureInfo culture)
    {
        var has = value switch
        {
            null => false,
            string s => !string.IsNullOrWhiteSpace(s),
            System.Collections.ICollection c => c.Count > 0,
            bool b => b,
            _ => true,
        };
        return parameter as string == "not" ? !has : has;
    }

    public object ConvertBack(object? value, Type targetType, object? parameter, CultureInfo culture) => throw new NotSupportedException();
}

public sealed class NotConverter : IValueConverter
{
    public object Convert(object? value, Type targetType, object? parameter, CultureInfo culture) => value is not true;
    public object ConvertBack(object? value, Type targetType, object? parameter, CultureInfo culture) => value is not true;
}
