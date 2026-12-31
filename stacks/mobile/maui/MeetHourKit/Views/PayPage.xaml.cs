using MeetHourKit.ViewModels;

namespace MeetHourKit.Views;

public partial class PayPage : KitPage
{
    public PayPage(PayViewModel model)
    {
        InitializeComponent();
        BindingContext = model;
    }
}
