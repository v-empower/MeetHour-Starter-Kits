// The shop (live shopping, fundraising: payment.mode "products"), on the home and meeting pages: the kit's products
// (GET /api/kit/products), an order form (name, e-mail, quantity) that places the order (POST /api/kit/orders), and this
// device's orders with their status (GET /api/kit/orders/{id} with the order's token, kept in the keychain). Test
// payments are paid at once; with Stripe the app opens Checkout in the system browser and asks for the orders again
// when it comes back to the front.
using System.Collections.ObjectModel;
using System.Windows.Input;
using MeetHourKit.Api;
using MeetHourKit.Kit;
using MeetHourKit.Screens;
using MeetHourKit.Services;
using MeetHourKit.Storage;
using static MeetHourKit.Kit.Features;

namespace MeetHourKit.ViewModels;

public sealed class ProductItem : ViewModel
{
    public ProductItem(KitState kit, ShopViewModel shop, Product product, ShopItem item) : base(kit)
    {
        Shop = shop;
        Product = product;
        Item = item;
        Choose = new Command(() => shop.Open(this));
        Cancel = new Command(() => shop.Close());
        Buy = new AsyncCommand(() => shop.BuyAsync(this));
        More = new Command(() => shop.Quantity = ClampQuantity(shop.Quantity + 1));
        Less = new Command(() => shop.Quantity = ClampQuantity(shop.Quantity - 1));
    }

    public ShopViewModel Shop { get; }
    public Product Product { get; }
    public ShopItem Item { get; }
    public string Icon => Kit.Theme.Icon;
    public bool HasImage => !string.IsNullOrWhiteSpace(Product.ImageUrl);
    public bool HasDescription => Item.Description.Length > 0;

    bool isOpen;
    public bool IsOpen { get => isOpen; set { if (Set(ref isOpen, value)) Raise(nameof(IsClosed)); } }
    public bool IsClosed => !isOpen;
    public string OrderButton => Shop.Model.OrderButton(Product, Shop.Quantity);
    public void QuantityChanged() => Raise(nameof(OrderButton));

    public ICommand Choose { get; }
    public ICommand Cancel { get; }
    public ICommand Buy { get; }
    public ICommand More { get; }
    public ICommand Less { get; }
}

public sealed record OrderRow(string Title, string Subtitle, bool Paid, string Status);

public sealed class ShopViewModel : ViewModel
{
    bool away;

    public ShopViewModel(KitState kit) : base(kit)
    {
        RetryLoad = new AsyncCommand(LoadProductsAsync);
        Refresh = new AsyncCommand(async () =>
        {
            Refreshing = true;
            await RefreshOrdersAsync();
            Refreshing = false;
        });
    }

    public ShopModel Model => ScreenModels.Shop(Kit.UseCase, Kit.Payments, products ?? []);
    List<Product>? products;

    public ObservableCollection<ProductItem> Products { get; } = new();
    public ObservableCollection<OrderRow> Orders { get; } = new();

    public bool Loading => products == null && LoadProblem == null;
    public bool Empty => products is { Count: 0 };
    Problem? loadProblem;
    public Problem? LoadProblem { get => loadProblem; set { Set(ref loadProblem, value); Raise(nameof(Loading)); } }

    string name = "", email = "", note = "", error = "";
    public string Name { get => name; set => Set(ref name, value); }
    public string Email { get => email; set => Set(ref email, value); }
    public string Note { get => note; set => Set(ref note, value); }
    public string Error { get => error; set => Set(ref error, value); }

    int quantity = 1;
    public int Quantity
    {
        get => quantity;
        set
        {
            if (!Set(ref quantity, value)) return;
            foreach (var p in Products) p.QuantityChanged();
        }
    }

    bool refreshing;
    public bool Refreshing { get => refreshing; set => Set(ref refreshing, value); }
    public bool HasOrders => Orders.Count > 0;
    public bool HasUnpaid { get; private set; }

    public ICommand RetryLoad { get; }
    public ICommand Refresh { get; }

    /// <summary>The booking's name and e-mail, once known (never over what the person typed).</summary>
    public void Prefill(string? buyerName, string? buyerEmail)
    {
        var (n, e) = BuyerPrefill(buyerName, buyerEmail);
        if (string.IsNullOrWhiteSpace(Name)) Name = n;
        if (string.IsNullOrWhiteSpace(Email)) Email = e;
    }

    public override void OnAppearing()
    {
        base.OnAppearing();
        Kit.Resumed += OnResumed;
        if (products == null) _ = LoadProductsAsync();
        _ = RefreshOrdersAsync();
    }

    public override void OnDisappearing()
    {
        base.OnDisappearing();
        Kit.Resumed -= OnResumed;
    }

    void OnResumed()
    {
        if (away) _ = RefreshOrdersAsync();
    }

    protected override void OnKitChanged()
    {
        RebuildItems();
        RaiseAll();
    }

    void RebuildItems()
    {
        var m = Model;
        var open = Products.FirstOrDefault(p => p.IsOpen)?.Product.Id;
        Products.Clear();
        foreach (var (p, i) in (products ?? []).Select((p, i) => (p, i)))
            Products.Add(new ProductItem(Kit, this, p, m.Items[i]) { IsOpen = p.Id == open });
    }

    async Task LoadProductsAsync()
    {
        LoadProblem = null;
        try
        {
            var r = await Kit.Api.ProductsAsync();
            products = r.Products;
            RebuildItems();
        }
        catch (Exception e)
        {
            LoadProblem = Problem.From(e, Kit);
        }
        RaiseAll();
    }

    public void Open(ProductItem item)
    {
        foreach (var p in Products) p.IsOpen = p == item;
        Quantity = 1;
        Error = "";
        Note = "";
    }

    public void Close()
    {
        foreach (var p in Products) p.IsOpen = false;
    }

    public async Task BuyAsync(ProductItem item)
    {
        Error = "";
        Note = "";
        var problem = BuyerProblem(Name, Email);
        if (problem.Length > 0)
        {
            Error = problem;
            return;
        }
        Busy = true;
        try
        {
            var r = await Kit.Api.OrderAsync(new OrderRequest(item.Product.Id, ClampQuantity(Quantity), Name.Trim(), Email.Trim()));
            var o = r.Order;
            await Kit.Store.SaveOrderAsync(new SavedOrder
            {
                Id = o.Id, ProductName = o.ProductName, Quantity = o.Quantity, Amount = o.Amount, Currency = o.Currency, Status = o.Status,
                CreatedAt = o.CreatedAt, BuyerName = o.BuyerName, BuyerEmail = o.BuyerEmail,
            }, r.OrderToken);
            Close();
            await ShowOrdersAsync(await Kit.Store.ListOrdersAsync());
            var outcome = OrderOutcome(r);
            var m = Model;
            if (outcome.Kind == OutcomeKind.Paid) Note = m.Ordered;
            else if (outcome.Kind == OutcomeKind.Checkout)
            {
                Note = m.Redirect;
                away = true;
                await Browsers.OpenCheckoutAsync(outcome.Url!);
                Note = m.Back;
            }
            else Note = m.Unpaid;
        }
        catch (Exception e)
        {
            Error = ApiErrors.Message(e);
        }
        finally
        {
            Busy = false;
        }
    }

    async Task RefreshOrdersAsync()
    {
        var list = await Kit.Store.ListOrdersAsync();
        await ShowOrdersAsync(list);
        foreach (var o in OrdersToRefresh(list, x => x.Status))
        {
            var token = await Kit.Store.GetOrderTokenAsync(o.Id);
            if (token == null) continue;
            try
            {
                var r = await Kit.Api.GetOrderAsync(o.Id, token);
                list = await Kit.Store.UpdateOrderStatusAsync(o.Id, r.Order.Status);
            }
            catch (KitApiException e) when (e.Status == 404)
            {
                // Gone from the kit server (a fresh store): forget it here too.
                await Kit.Store.ForgetOrderAsync(o.Id);
                list = await Kit.Store.ListOrdersAsync();
            }
            catch (KitApiException) { /* not reachable now: try again later */ }
        }
        if (OrdersToRefresh(list, x => x.Status).Count == 0) away = false;
        await ShowOrdersAsync(list);
    }

    Task ShowOrdersAsync(List<SavedOrder> list)
    {
        var m = Model;
        Orders.Clear();
        foreach (var o in list)
            Orders.Add(new OrderRow(
                $"{o.ProductName}{(o.Quantity > 1 ? $" × {o.Quantity}" : "")}",
                $"{FormatMoney(o.Amount, o.Currency)} · {Fill.FormatTime(o.CreatedAt)}",
                o.Status == "paid",
                o.Status == "paid" ? m.Paid : m.Unpaid));
        HasUnpaid = list.Any(o => o.Status != "paid");
        Raise(nameof(HasOrders));
        Raise(nameof(HasUnpaid));
        return Task.CompletedTask;
    }
}
