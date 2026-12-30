<?php

// The kit's pages. They render the theme and texts; the interactive parts (booking, waiting room, meeting, host
// dashboard) call the kit API from public/js/*.js.

use App\Http\Controllers\PageController;
use Illuminate\Support\Facades\Route;

$id = '[A-Za-z0-9_-]+';

Route::get('/', [PageController::class, 'home']);
Route::get('/book', [PageController::class, 'book']);
Route::get('/visit/{id}/waiting', [PageController::class, 'waiting'])->where('id', $id);
Route::get('/visit/{id}', [PageController::class, 'visit'])->where('id', $id);
Route::get('/host', [PageController::class, 'host']);
Route::get('/host/session/{id}', [PageController::class, 'hostSession'])->where('id', $id);
Route::get('/host/session/{id}/observe', [PageController::class, 'hostObserve'])->where('id', $id);
