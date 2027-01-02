// Unknown addresses (the server answers them with status 404).
import 'package:material_ui/material_ui.dart';

import '../router.dart';
import '../widgets/ui.dart';

class NotFoundPage extends StatelessWidget {
  const NotFoundPage({super.key});

  @override
  Widget build(BuildContext context) => AppPage(
    child: Align(
      alignment: Alignment.centerLeft,
      child: KitCard(
        maxWidth: 560,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Heading('This page could not be found', level: 1, style: KitText.h1(context, size: 28)),
            Para('The link may be old or mistyped.', style: KitText.muted(context)),
            KitButton('Back to home', onPressed: () => context.go('/')),
          ],
        ),
      ),
    ),
  );
}
