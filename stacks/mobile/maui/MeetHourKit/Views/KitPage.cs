// The base of every page: tells its view model when it comes on screen and when it leaves (polling, the kit's
// changes, coming back from the browser).
using MeetHourKit.ViewModels;

namespace MeetHourKit.Views;

public abstract class KitPage : ContentPage
{
    protected ViewModel Model => (ViewModel)BindingContext;

    protected override void OnAppearing()
    {
        base.OnAppearing();
        Model.OnAppearing();
    }

    protected override void OnDisappearing()
    {
        base.OnDisappearing();
        Model.OnDisappearing();
    }
}
