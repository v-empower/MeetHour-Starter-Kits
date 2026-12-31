import { TestBed } from '@angular/core/testing';
import { Title } from '@angular/platform-browser';
import { Router, TitleStrategy, provideRouter } from '@angular/router';
import { Component } from '@angular/core';
import { KitTitleStrategy } from './title';
import { provideKit } from '../testing/kit-context';

@Component({ template: '' })
class Blank {}

describe('page titles', () => {
  it('reads "<page> · <app name>", and the app name alone on the home page', async () => {
    TestBed.configureTestingModule({
      providers: [provideKit(), provideRouter([{ path: '', component: Blank }, { path: 'book', component: Blank, title: 'Book' }]), { provide: TitleStrategy, useClass: KitTitleStrategy }],
    });
    const router = TestBed.inject(Router);
    const title = TestBed.inject(Title);
    await router.navigateByUrl('/book');
    expect(title.getTitle()).toBe('Book · Clinic');
    await router.navigateByUrl('/');
    expect(title.getTitle()).toBe('Clinic');
  });
});
