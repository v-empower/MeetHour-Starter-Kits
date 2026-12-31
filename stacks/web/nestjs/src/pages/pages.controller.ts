// The kit's pages (views/*.ejs): home, booking, waiting room, the meeting, the host dashboard, and the host's own and the
// silent observer's view of a session.
import { Controller, Get, Header, NotFoundException, Param, Render } from '@nestjs/common';
import { PagesService } from './pages.service';


@Controller()
export class PagesController {
  constructor(private readonly pages: PagesService) {}

  @Get()
  @Render('home')
  home() {
    return this.pages.home();
  }

  @Get('book')
  @Render('book')
  book() {
    return this.pages.book();
  }

  @Get('visit/:id/waiting')
  @Header('Cache-Control', 'no-store')
  @Render('waiting')
  waiting(@Param('id') id: string) {
    return this.pages.waiting(id);
  }

  @Get('visit/:id')
  @Header('Cache-Control', 'no-store')
  @Render('visit')
  visit(@Param('id') id: string) {
    return this.pages.visit(id);
  }

  @Get('host')
  @Header('Cache-Control', 'no-store')
  @Render('host')
  host() {
    return this.pages.host();
  }

  @Get('host/session/:id')
  @Header('Cache-Control', 'no-store')
  @Render('host-session')
  hostSession(@Param('id') id: string) {
    return this.pages.hostSession(id);
  }

  @Get('host/session/:id/observe')
  @Header('Cache-Control', 'no-store')
  @Render('host-session')
  hostObserve(@Param('id') id: string) {
    const page = this.pages.hostObserve(id);
    if (!page) throw new NotFoundException();
    return page;
  }
}
