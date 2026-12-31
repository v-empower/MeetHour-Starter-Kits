using MeetHourKit.ViewModels;

namespace MeetHourKit.Views;

public partial class VisitPage : KitPage
{
    public VisitPage(VisitViewModel model)
    {
        InitializeComponent();
        BindingContext = model;
    }
}
