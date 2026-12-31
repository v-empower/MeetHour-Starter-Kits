using MeetHourKit.ViewModels;

namespace MeetHourKit.Views;

public partial class HostListPage : KitPage
{
    public HostListPage(HostListViewModel model)
    {
        InitializeComponent();
        BindingContext = model;
    }
}
