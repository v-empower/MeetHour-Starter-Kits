using MeetHourKit.ViewModels;

namespace MeetHourKit.Views;

public partial class HostPage : KitPage
{
    public HostPage(HostViewModel model)
    {
        InitializeComponent();
        BindingContext = model;
    }
}
