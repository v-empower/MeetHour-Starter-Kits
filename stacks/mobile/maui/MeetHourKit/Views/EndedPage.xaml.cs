using MeetHourKit.ViewModels;

namespace MeetHourKit.Views;

public partial class EndedPage : KitPage
{
    public EndedPage(EndedViewModel model)
    {
        InitializeComponent();
        BindingContext = model;
    }
}
