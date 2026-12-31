using MeetHourKit.ViewModels;

namespace MeetHourKit.Views;

public partial class SettingsPage : KitPage
{
    public SettingsPage(SettingsViewModel model)
    {
        InitializeComponent();
        BindingContext = model;
    }
}
