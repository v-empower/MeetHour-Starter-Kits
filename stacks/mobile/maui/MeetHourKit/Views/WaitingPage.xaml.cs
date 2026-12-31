using MeetHourKit.ViewModels;

namespace MeetHourKit.Views;

public partial class WaitingPage : KitPage
{
    public WaitingPage(WaitingViewModel model)
    {
        InitializeComponent();
        BindingContext = model;
    }
}
