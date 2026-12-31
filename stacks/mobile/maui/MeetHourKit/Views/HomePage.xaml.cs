using MeetHourKit.ViewModels;

namespace MeetHourKit.Views;

public partial class HomePage : KitPage
{
    public HomePage(HomeViewModel model)
    {
        InitializeComponent();
        BindingContext = model;
    }

    async void OnHowItWorks(object? sender, EventArgs e) => await Scroll.ScrollToAsync(How, ScrollToPosition.Start, true);
}
