using MeetHourKit.ViewModels;

namespace MeetHourKit.Views;

public partial class HostSessionPage : KitPage
{
    public HostSessionPage(HostSessionViewModel model)
    {
        InitializeComponent();
        BindingContext = model;
    }
}
