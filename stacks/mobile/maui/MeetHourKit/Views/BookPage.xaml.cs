using MeetHourKit.ViewModels;

namespace MeetHourKit.Views;

public partial class BookPage : KitPage
{
    public BookPage(BookViewModel model)
    {
        InitializeComponent();
        BindingContext = model;
    }
}
