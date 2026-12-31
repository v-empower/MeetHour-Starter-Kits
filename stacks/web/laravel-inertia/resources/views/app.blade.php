{{-- The page frame the Vue pages render into (resources/js/app.js): the tab title, the theme colours (light and dark)
     as CSS variables, the kit's stylesheet (public/css/kit.css), the Vite bundle, and the page and its props (@inertia). --}}
<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>{{ $pageTitle }}</title>
    <meta name="description" content="{{ $description }}">
    {{-- Light by default, dark with the system setting, and the switch's choice (data-scheme) over both. --}}
    <style>{!! $themeCss !!}</style>
    <script>try{var s=localStorage.getItem('kit-scheme');if(s)document.documentElement.dataset.scheme=s}catch(e){}</script>
    <link rel="stylesheet" href="{{ \App\Support\Asset::url('css/kit.css') }}">
    @vite('resources/js/app.js')
</head>
<body>
@inertia
</body>
</html>
